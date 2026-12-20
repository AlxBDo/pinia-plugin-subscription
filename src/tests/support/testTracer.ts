import { createEventsRegistry } from '../../factories/events-registry'
import type { Event } from '../../types/events'
import type { TraceEvent, TraceEventMetadata, TraceHandler, TracePayload, Tracer } from '../../../packages/devtools/src/types/core-trace'

interface TestTracerHandler {
    closeGroup: (payload: Pick<TraceEvent, 'groupId' | 'scope'>) => void
    createTracer: (source: string) => Tracer
    hasTraceListeners?: () => boolean
    startGroup: (payload: Pick<TraceEvent, 'groupId' | 'scope'>) => void
}

export function eventsForTracer(handler: TestTracerHandler) {
    const registry = createEventsRegistry()
    const consume = (event: Event) => {
        const payload = (typeof event.payload === 'function' ? event.payload() : event.payload) ?? {}
        if (!payload || Array.isArray(payload)) { return }
        const operation = payload.operation
        const groupId = operation && typeof operation === 'object'
            ? JSON.stringify(operation)
            : typeof payload.groupId === 'string' ? payload.groupId : undefined
        const group = { ...payload, groupId, scope: event.scope }
        if (event.name === 'debug:group:start' || event.name === 'debug:operation:start' || event.name === 'plugin:execution:start') {
            handler.startGroup(group)
            return
        }
        if (event.name === 'debug:group:end' || event.name === 'debug:operation:end' || event.name === 'plugin:execution:end') {
            handler.closeGroup(group)
            return
        }
        const tracer = handler.createTracer(event.source === 'PluginOrchestrator' ? 'pinia-plugin-subscription' : (event.source ?? 'Store'))
        if (event.payloadFormat === 'data' || event.payloadFormat === 'error') {
            const namespace = event.name.slice('debug:'.length)
            const data = event.payload === undefined ? undefined : payload
            if (event.payloadFormat === 'error') {
                tracer.error(namespace, namespace, event.error, data, event.scope)
            } else {
                tracer.debug(namespace, namespace, data, event.scope)
            }
            return
        }
        const label = String(payload.label)
        const namespace = String(payload.namespace)
        const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
            ? payload.data : undefined
        const diagnosticData = payload.actionId !== undefined || payload.groupId !== undefined
            ? { ...data, actionId: payload.actionId, groupId: payload.groupId }
            : data
        if (payload.level === 'error') {
            tracer.error(label, namespace, payload.error, diagnosticData, event.scope)
        } else {
            tracer.debug(label, namespace, diagnosticData, event.scope)
        }
    }
    registry.createSubscriber('test-tracer', [
        { name: 'debug:*', subscribed: event => event.name.startsWith('debug:'), consume },
        { name: 'plugin:execution:start', subscribed: event => event.name === 'plugin:execution:start', consume },
        { name: 'plugin:execution:end', subscribed: event => event.name === 'plugin:execution:end', consume }
    ])
    return registry
}

interface TestListener {
    filter: (event: TraceEventMetadata) => boolean
    handler: TraceHandler
}

/**
 * Minimal in-memory trace collector for core event tests.
 */
export function createTestTracerRegistry() {
    let listeners: TestListener[] = []
    const openGroups = new Map<string, string[]>()

    const currentGroupId = (scope?: string) => {
        const stack = scope ? openGroups.get(scope) : undefined
        return stack?.[stack.length - 1]
    }

    function track(action: 'close' | 'open', { groupId, scope }: Pick<TraceEvent, 'groupId' | 'scope'>) {
        if (!groupId || !scope) { return }

        const stack = openGroups.get(scope) ?? []
        if (action === 'open') {
            openGroups.set(scope, [...stack, groupId])
            return
        }

        const index = stack.lastIndexOf(groupId)
        if (index >= 0) { stack.splice(index, 1) }
        if (!stack.length) { openGroups.delete(scope) }
    }

    function createTracer(source: string): Tracer {
        const emit = (level: TraceEvent['level'], label: string, namespace: string, payload?: TracePayload, scope?: string, error?: unknown) => {
            const metadata: TraceEventMetadata = { label, level, namespace, scope: scope ?? tracer.scope, source }
            const matched = listeners.filter(listener => listener.filter(metadata))
            if (!matched.length) { return }

            const resolved = typeof payload === 'function' ? payload() : payload
            const { actionId, groupId: payloadGroupId, ...rest } = resolved ?? {}
            const groupId = typeof payloadGroupId === 'string' ? payloadGroupId : currentGroupId(metadata.scope)
            const lifted = typeof actionId === 'string' || typeof payloadGroupId === 'string'
            const event: TraceEvent = {
                ...metadata,
                ...(typeof actionId === 'string' && { actionId }),
                ...(groupId !== undefined && { groupId }),
                ...(error !== undefined && { error }),
                ...(resolved !== undefined && { payload: lifted ? rest : resolved }),
                timestamp: Date.now()
            }

            matched.forEach(listener => listener.handler(event))
        }

        const tracer: Tracer = {
            debug: (label, namespace, payload, scope) => emit('debug', label, namespace, payload, scope),
            error: (label, namespace, error, payload, scope) => emit('error', label, namespace, payload, scope, error),
            scope: undefined,
            source
        }

        return tracer
    }

    const tracerHandler: TestTracerHandler = {
        closeGroup: event => track('close', event),
        createTracer,
        hasTraceListeners: () => listeners.length > 0,
        startGroup: event => track('open', event)
    }

    return {
        addListener(listener: Partial<TestListener> & { handler: TraceHandler }) {
            const registered: TestListener = { filter: () => true, ...listener }
            listeners.push(registered)
            return () => { listeners = listeners.filter(item => item !== registered) }
        },
        clearTraceListeners() { listeners = [] },
        tracerHandler
    }
}
