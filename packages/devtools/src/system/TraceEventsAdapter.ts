import { PLUGIN_EVENTS, STORE_EVENTS } from 'pinia-plugin-subscription/helpers'
import Tracer from './Tracer'
import TraceGroupState from './TraceGroupState'
import { traceGroups } from '../utils/trace-group-ids'
import type { Event } from 'pinia-plugin-subscription/types'
import type { TraceEventContext } from '../types/trace-events'
import type { TraceListener, TracerOptions } from '../types/trace'

function operationDetails(scope: string | undefined, payload: Record<string, unknown>): { groupId?: string, label?: string } {
    if (!scope) { return {} }
    let operation: unknown
    try {
        operation = Object.getOwnPropertyDescriptor(payload, 'operation')?.value
    } catch {
        return {}
    }
    if (!operation || typeof operation !== 'object') { return {} }
    try {
        const kind = Object.getOwnPropertyDescriptor(operation, 'kind')?.value
        const sequence = Object.getOwnPropertyDescriptor(operation, 'sequence')?.value
        const action = Object.getOwnPropertyDescriptor(operation, 'action')?.value
        const subscriber = Object.getOwnPropertyDescriptor(operation, 'subscriber')?.value
        if (kind === 'plugin') { return { groupId: traceGroups.plugin(scope) } }
        if (typeof sequence !== 'number') { return {} }
        if (kind === 'subscriber:deferred' && typeof subscriber === 'string') {
            return { groupId: traceGroups.pluginDeferred(scope, subscriber, sequence), label: kind }
        }
        if (kind === 'store:mutation') {
            return { groupId: traceGroups.onMutation(scope, sequence), label: 'store:onMutation' }
        }
        if (kind === 'store:reset') { return { groupId: traceGroups.reset(scope, sequence) } }
        if (typeof action !== 'string') { return {} }
        if (kind === 'store:action') {
            return { groupId: traceGroups.onAction(scope, action, sequence), label: `store:onAction:${action}` }
        }
        if (kind === 'store:action:after') {
            return { groupId: traceGroups.onActionAfter(scope, action, sequence), label: `store:onAction:after:${action}` }
        }
        if (kind === 'store:action:onError') {
            return { groupId: traceGroups.onActionError(scope, action, sequence), label: `store:onAction:onError:${action}` }
        }
    } catch {
        return {}
    }
    return {}
}

function explicitGroupId(payload: Record<string, unknown>): string | undefined {
    try {
        const value = Object.getOwnPropertyDescriptor(payload, 'groupId')?.value
        return typeof value === 'string' ? value : undefined
    } catch {
        return undefined
    }
}

export default class TraceEventsAdapter {
    constructor(
        private readonly groups: TraceGroupState,
        private readonly listeners: TraceListener[],
        private readonly options: Pick<TracerOptions, 'journal' | 'redactor' | 'side'>
    ) { }

    consume = (event: Event): void => {
        const payload = (typeof event.payload === 'function' ? event.payload() : event.payload) ?? {}
        if (Array.isArray(payload) && event.payloadFormat !== 'data' && event.payloadFormat !== 'error') { return }
        const context: TraceEventContext = {
            event,
            instanceId: 'instanceId' in event && typeof event.instanceId === 'string' ? event.instanceId : undefined,
            payload: Array.isArray(payload) ? { value: payload } : payload,
            scope: event.scope,
            source: event.source === 'PluginOrchestrator' ? 'pinia-plugin-subscription' : (event.source ?? 'unknown')
        }
        if (event.name === 'debug:group:start' || event.name === 'debug:group:end'
            || event.name === 'debug:operation:start' || event.name === 'debug:operation:end'
            || event.name === PLUGIN_EVENTS.EXECUTION.START || event.name === PLUGIN_EVENTS.EXECUTION.END) {
            this.consumeGroup(context)
        } else if (event.name.startsWith('debug:')) {
            this.consumeDebug(context)
        } else {
            this.consumeCoreEvent(context)
        }
    }

    private tracer({ instanceId, scope, source }: TraceEventContext, options: TracerOptions = {}): Tracer {
        return new Tracer(source, this.listeners, {
            ...this.options,
            currentGroupId: () => this.groups.current(instanceId ?? scope),
            ...options
        })
    }

    private consumeGroup(context: TraceEventContext): void {
        const { event, instanceId, payload, scope } = context
        const details = operationDetails(scope, payload)
        const groupId = explicitGroupId(payload) ?? details.groupId
        const debugBoundary = event.name === 'debug:group:start' || event.name === 'debug:group:end'
            || event.name === 'debug:operation:start' || event.name === 'debug:operation:end'
        if (event.name.endsWith(':start')) {
            if (debugBoundary) {
                this.groups.startDebugGroup(scope, groupId, instanceId)
            } else {
                this.groups.start({ groupId, scope }, instanceId)
            }
            if (event.name !== PLUGIN_EVENTS.EXECUTION.START && payload.emitTrace !== false) {
                const label = details.label ?? (typeof payload.label === 'string' ? payload.label : 'context')
                this.tracer(context, { correlation: { groupId } })
                    .debug(`PluginOrchestrator:${label}`, `pluginorchestrator:${label.toLowerCase()}`, payload, scope)
            }
        } else if (debugBoundary) {
            this.groups.endDebugGroup(scope, groupId, instanceId)
        } else {
            this.groups.endLifecycleGroup(scope, groupId, instanceId)
        }
    }

    private consumeCoreEvent(context: TraceEventContext): void {
        const { event, instanceId, payload, scope } = context
        const groupId = explicitGroupId(payload) ?? operationDetails(scope, payload).groupId
        if (event.name === STORE_EVENTS.ACTION_BEFORE) {
            this.groups.startAction(scope, groupId, instanceId)
        }
        const tracer = this.tracer(context, { correlation: { groupId }, reportUnhandledErrors: false })
        const label = `PluginOrchestrator:${event.name}`
        const namespace = `pluginorchestrator:${event.name}`
        if (event.name === STORE_EVENTS.ACTION_ERROR || event.name === STORE_EVENTS.ACTION_ON_ERROR) {
            const { error, ...data } = payload
            tracer.error(label, namespace, error, data, scope)
        } else {
            tracer.debug(label, namespace, payload, scope)
        }
        if (groupId && (event.name === STORE_EVENTS.ACTION_AFTER
            || event.name === STORE_EVENTS.ACTION_ON_ERROR || event.name === STORE_EVENTS.ACTION_ERROR)) {
            const actionGroup = event.name === STORE_EVENTS.ACTION_ERROR ? groupId : groupId.slice(0, groupId.lastIndexOf('/'))
            this.groups.endAction(scope, actionGroup, instanceId)
        }
        if (event.name === STORE_EVENTS.DISPOSE && (instanceId ?? scope)) {
            this.groups.clear(instanceId ?? scope)
        }
    }

    private consumeDebug(context: TraceEventContext): void {
        const { event, payload, scope } = context
        if (event.payloadFormat === 'data' || event.payloadFormat === 'error') {
            const namespace = event.name.slice('debug:'.length)
            const groupId = explicitGroupId(payload) ?? operationDetails(scope, payload).groupId
            const tracer = this.tracer(context, { correlation: { groupId } })
            const data = event.payload === undefined ? undefined : payload
            if (event.payloadFormat === 'error') {
                tracer.error(namespace, namespace, event.error, data, scope)
            } else {
                tracer.debug(namespace, namespace, data, scope)
            }
            return
        }
        const label = typeof payload.label === 'string' ? payload.label : event.name
        const namespace = typeof payload.namespace === 'string' ? payload.namespace : event.name
        const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
            ? payload.data as Record<string, unknown> : undefined
        const operationGroup = data ? operationDetails(scope, data).groupId : undefined
        const groupId = explicitGroupId(payload) ?? operationGroup
        const correlation = {
            ...(typeof payload.actionId === 'string' && { actionId: payload.actionId }),
            ...(groupId && { groupId })
        }
        const tracer = this.tracer(context, { correlation })
        if (payload.level === 'error') {
            tracer.error(label, namespace, payload.error, data, scope)
        } else {
            tracer.debug(label, namespace, data, scope)
        }
    }
}
