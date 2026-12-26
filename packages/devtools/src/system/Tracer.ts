import type { AnyObject } from '../types'
import type { Tracer as TracerContract } from '../types/core-trace'
import type {
    TraceEvent,
    TraceEventMetadata,
    TraceJournal,
    TraceLevel,
    TraceListener,
    TracePayload,
    TraceSide,
    TracerOptions,
} from '../types/trace'

function resolvePayload(payload: TracePayload): AnyObject | undefined {
    if (typeof payload !== 'function') {
        return payload
    }

    try {
        return payload()
    } catch (error) {
        return { __tracePayloadError: error }
    }
}

/**
 * Emits structured trace events.
 *
 * Payload factories are resolved only when an event is observed, before filtering.
 */
export default class Tracer implements TracerContract {
    private readonly _currentGroupId?: TracerOptions['currentGroupId']
    private readonly _correlation?: TracerOptions['correlation']
    private readonly _eventEmitter?: TracerOptions['eventEmitter']
    private readonly _instanceId?: string
    private readonly _journal?: TraceJournal
    private readonly _listeners: TraceListener[] = []
    private readonly _redactor?: (payload: AnyObject) => AnyObject
    private readonly _reportUnhandledErrors: boolean
    private _scope?: string
    private readonly _side: TraceSide
    private readonly _source: string

    constructor(source: string, listeners: TraceListener[], options: TracerOptions = {}) {
        this._currentGroupId = options.currentGroupId
        this._correlation = options.correlation
        this._eventEmitter = options.eventEmitter
        this._instanceId = options.instanceId
        this._journal = options.journal
        this._redactor = options.redactor
        this._reportUnhandledErrors = options.reportUnhandledErrors ?? true
        this._side = options.side ?? 'client'
        this._scope = options.scope
        this._source = source
        this._listeners = listeners
    }

    get scope(): string | undefined {
        return this._scope
    }

    set scope(scope: string | undefined) {
        this._scope = scope
    }

    get source(): string {
        return this._source
    }

    debug(label: string, namespace: string, payload?: TracePayload, scope?: string): void {
        this.publish('debug', label, namespace, payload, scope)
    }

    /** Relays the error to matching listeners, or reports it when none match. */
    error(label: string, namespace: string, error: unknown, payload?: TracePayload, scope?: string): void {
        this.publish('error', label, namespace, payload, scope, error)
    }

    private publish(level: TraceLevel, label: string, namespace: string, payload?: TracePayload, scope?: string, error?: unknown): void {
        if (!this._eventEmitter) {
            this.emit(level, label, namespace, payload, scope, error)
            return
        }
        const name = `debug:${namespace}`
        if (!this._eventEmitter.messenger.hasSubscribers(name, this._instanceId)) {
            if (level === 'error') { console.error('Unhandled error trace event:', error) }
            return
        }
        const delivered = this._eventEmitter.emitEvent({
            name,
            scope: scope ?? this._scope,
            source: this._source,
            instanceId: this._instanceId,
            payload: () => {
                const resolved = payload !== undefined ? resolvePayload(payload) : undefined
                let actionId: unknown
                let groupId: unknown
                if (resolved) {
                    try {
                        actionId = Object.getOwnPropertyDescriptor(resolved, 'actionId')?.value
                        groupId = Object.getOwnPropertyDescriptor(resolved, 'groupId')?.value
                    } catch {
                        // The consumer handles unreadable payloads during redaction.
                    }
                }
                return { label, namespace, level, error, actionId, groupId, data: resolved }
            }
        })
        if (!delivered && level === 'error') { console.error('Unhandled error trace event:', error) }
    }

    private redact(payload: AnyObject): AnyObject {
        try {
            return this._redactor!(payload)
        } catch (error) {
            // never leak the raw payload when redaction fails
            return { __traceRedactionError: error instanceof Error ? error.message : String(error) }
        }
    }

    private liveContextResolver(
        namespace: string,
        raw: AnyObject | undefined,
        recorded: AnyObject | undefined
    ): (() => AnyObject | undefined) | undefined {
        if (!this._redactor || !namespace.endsWith(':context') || !recorded || !raw) { return }

        let store: unknown
        try {
            store = Object.getOwnPropertyDescriptor(raw, 'store')?.value
        } catch {
            return
        }
        if (!store || (typeof store !== 'object' && typeof store !== 'function')) { return }

        const storeRef = new WeakRef(store)
        return () => {
            const liveStore = storeRef.deref()
            if (!liveStore) { return recorded }

            const refreshed = this.redact({ store: liveStore })
            return '__traceRedactionError' in refreshed
                ? refreshed
                : { ...recorded, store: refreshed.store }
        }
    }

    private buildMetadata(level: TraceLevel, label: string, namespace: string, scope?: string): TraceEventMetadata {
        return {
            label,
            level,
            namespace,
            scope: scope ?? this._scope,
            source: this._source
        }
    }

    private matchListeners(metadata: TraceEventMetadata) {
        const matched: TraceListener[] = []

        for (const listener of this._listeners) {
            try {
                if (listener.filter(metadata)) {
                    matched.push(listener)
                }
            } catch (error) {
                console.error('Error in trace listener filter:', error)
            }
        }

        return matched
    }

    private emit(
        level: TraceLevel,
        label: string,
        namespace: string,
        payload?: TracePayload,
        scope?: string,
        error?: unknown
    ): void {
        if (this._listeners.length === 0 && !this._journal) {
            if (level === 'error' && this._reportUnhandledErrors) {
                console.error('Unhandled error trace event:', error)
            }
            return
        }

        const metadata = this.buildMetadata(level, label, namespace, scope)
        const raw = payload !== undefined ? resolvePayload(payload) : undefined
        const resolved = raw !== undefined ? (this._redactor ? this.redact(raw) : raw) : undefined
        const { actionId, groupId: payloadGroupId, ...rest } = resolved ?? {}
        const groupId = typeof this._correlation?.groupId === 'string' ? this._correlation.groupId : typeof payloadGroupId === 'string'
            ? payloadGroupId
            : this._currentGroupId?.(metadata.scope)
        if (typeof this._correlation?.actionId === 'string') { metadata.actionId = this._correlation.actionId }
        else if (typeof actionId === 'string') { metadata.actionId = actionId }
        if (groupId !== undefined) { metadata.groupId = groupId }
        const matched = this._listeners.length ? this.matchListeners(metadata) : []

        if (matched.length === 0 && !this._journal) {
            if (level === 'error' && this._reportUnhandledErrors) {
                console.error('Unhandled error trace event:', error)
            }
            return
        }

        const lifted = typeof actionId === 'string' || typeof payloadGroupId === 'string'
        const event: TraceEvent = {
            ...metadata,
            ...(metadata.actionId !== undefined && { actionId: metadata.actionId }),
            ...(groupId !== undefined && { groupId }),
            ...(error !== undefined && { error }),
            ...(resolved !== undefined && { payload: lifted ? rest : resolved }),
            ...(this._journal && { seq: this._journal.nextSeq(), side: this._side }),
            timestamp: Date.now()
        }

        this._journal?.append(event, this.liveContextResolver(namespace, raw, event.payload))

        if (matched.length === 0 && level === 'error' && this._reportUnhandledErrors) {
            console.error('Unhandled error trace event:', error)
        }

        for (const listener of matched) {
            try {
                listener.handler(event)
            } catch (error) {
                // a faulty listener must never break the traced code
                console.error('Error in trace listener:', error)
            }
        }
    }
}
