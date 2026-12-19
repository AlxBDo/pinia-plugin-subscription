import { PLUGIN_EVENTS, STORE_EVENTS } from 'pinia-plugin-subscription/helpers'
import Tracer from './Tracer'
import TraceGroupState from './TraceGroupState'
import type { Event } from 'pinia-plugin-subscription/types'
import type { TraceEventContext } from '../types/trace-events'
import type { TraceListener, TracerOptions } from '../types/trace'

export default class TraceEventsAdapter {
    constructor(
        private readonly groups: TraceGroupState,
        private readonly listeners: TraceListener[],
        private readonly options: Pick<TracerOptions, 'journal' | 'redactor' | 'side'>
    ) { }

    consume = (event: Event): void => {
        const payload = (typeof event.payload === 'function' ? event.payload() : event.payload) ?? {}
        if (Array.isArray(payload)) { return }
        const context: TraceEventContext = {
            event,
            instanceId: 'instanceId' in event && typeof event.instanceId === 'string' ? event.instanceId : undefined,
            payload,
            scope: event.scope,
            source: event.source === 'PluginOrchestrator' ? 'pinia-plugin-subscription' : (event.source ?? 'unknown')
        }
        if (event.name === 'debug:group:start' || event.name === 'debug:group:end'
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
        const groupId = typeof payload.groupId === 'string' ? payload.groupId : undefined
        if (event.name.endsWith(':start')) {
            if (event.name === 'debug:group:start') {
                this.groups.startDebugGroup(scope, groupId, instanceId)
            } else {
                this.groups.start({ groupId, scope }, instanceId)
            }
            if (event.name !== PLUGIN_EVENTS.EXECUTION.START && payload.emitTrace !== false) {
                const label = typeof payload.label === 'string' ? payload.label : 'context'
                this.tracer(context).debug(`PluginOrchestrator:${label}`, `pluginorchestrator:${label.toLowerCase()}`, payload, scope)
            }
        } else if (event.name === 'debug:group:end') {
            this.groups.endDebugGroup(scope, groupId, instanceId)
        } else {
            this.groups.endLifecycleGroup(scope, groupId, instanceId)
        }
    }

    private consumeCoreEvent(context: TraceEventContext): void {
        const { event, instanceId, payload, scope } = context
        const groupId = typeof payload.groupId === 'string' ? payload.groupId : undefined
        if (event.name === STORE_EVENTS.ACTION_BEFORE) {
            this.groups.startAction(scope, groupId, instanceId)
        }
        const tracer = this.tracer(context, { reportUnhandledErrors: false })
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
        const label = typeof payload.label === 'string' ? payload.label : event.name
        const namespace = typeof payload.namespace === 'string' ? payload.namespace : event.name
        const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
            ? payload.data as Record<string, unknown> : undefined
        const correlation = {
            ...(typeof payload.actionId === 'string' && { actionId: payload.actionId }),
            ...(typeof payload.groupId === 'string' && { groupId: payload.groupId })
        }
        const tracer = this.tracer(context, { correlation })
        if (payload.level === 'error') {
            tracer.error(label, namespace, payload.error, data, scope)
        } else {
            tracer.debug(label, namespace, data, scope)
        }
    }
}
