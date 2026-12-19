import StoreEvent from '../events/StoreEvent'
import { getStoreInstanceId } from '../utils/store'

import type { Store } from "pinia"
import type { DebugPayload, EventPayloadFactory, EventRegistry } from '../types/events'

function diagnosticPayload(label: string, namespace: string, payload?: DebugPayload): Record<string, unknown> {
    const data = typeof payload === 'function' ? payload() : payload
    let actionId: unknown
    let groupId: unknown
    if (data) {
        try {
            actionId = Object.getOwnPropertyDescriptor(data, 'actionId')?.value
            groupId = Object.getOwnPropertyDescriptor(data, 'groupId')?.value
        } catch {
            // Leave the original data for the consumer to report or redact.
        }
    }
    return {
        label, namespace,
        ...(actionId !== undefined && { actionId }),
        ...(groupId !== undefined && { groupId }),
        ...(data !== undefined && { data })
    }
}

/**
 * Abstract class for Plugin implementations.
 */
export default abstract class TraceableEmitter {
    protected abstract _name: string
    protected _eventsRegistry?: EventRegistry
    protected traceOptions = { prefixLabelWithName: false }
    get name(): string {
        return this._name
    }

    protected get defaultEventScope(): string | undefined {
        return undefined
    }

    protected get defaultEventInstanceId(): string | undefined {
        return undefined
    }

    /**
     * Initializes the store events emitter with the given name and trace options.
     * @param name The name of the emitter.
     * @param prefixLabelWithName Whether to prefix trace labels with the emitter name.
     */
    constructor({ prefixLabelWithName }: { prefixLabelWithName?: boolean } = { prefixLabelWithName: false }) {
        this.traceOptions.prefixLabelWithName = prefixLabelWithName ?? false
    }


    /**
     * Emits an event to all subscribers of the given store.
     * @param store The store instance to emit the event for.
     * @param event The name of the event to emit.
     * @param payload Optional payload factory function for the event.
     */
    protected emit(store: Store, event: string, payload?: EventPayloadFactory): void {
        if (!this.storeHasEventSubscription(store, event)) {
            return
        }

        this._eventsRegistry?.emitter?.emitEvent(new StoreEvent(event, {
            payload,
            source: this.name,
            scope: store.$id,
            instanceId: getStoreInstanceId(store)
        }))
    }

    protected storeHasEventSubscription(store: Store, eventName: string): boolean {
        return !!this._eventsRegistry?.emitter.messenger.hasUnscopedSubscribers(eventName)
            || (this._eventsRegistry?.subscriptionsRegistry.has(store, eventName) ?? false)
    }

    /**
     * Emits a structured trace event.
     * Prefer the factory form for `payload`: it is only resolved when consumed.
     * @param label The label for the trace event.
     * @param scope Optional scope for the trace event.
     * @param payload Optional payload for the trace event.
     * @param namespace Optional namespace for the trace event.
     */
    protected trace(label: string, scope?: string, payload?: DebugPayload, namespace?: string): void {
        label = this.traceLabelFormatter(label)
        this.emitDiagnostic(namespace ?? label.toLowerCase(), scope,
            () => diagnosticPayload(label, namespace ?? label.toLowerCase(), payload))
    }

    /**
     * Emits a structured error event, or reports it with `console.error` when tracing is disabled.
     * @param label The label for the error event.
     * @param error The error object.
     * @param scope Optional scope for the error event.
     * @param payload Optional payload for the error event.
     * @param namespace Optional namespace for the error event.
     */
    protected traceError(label: string, error: unknown, scope?: string, payload?: DebugPayload, namespace?: string): void {
        label = this.traceLabelFormatter(label)
        if (!this.emitDiagnostic(namespace ?? label.toLowerCase(), scope, () => ({
            ...diagnosticPayload(label, namespace ?? label.toLowerCase(), payload), level: 'error', error
        }))) {
            console.error(error)
        }
    }

    protected emitDiagnostic(name: string, scope: string | undefined, payload: () => Record<string, unknown>, instanceId?: string): boolean {
        const eventName = `debug:${name}`
        const emitter = this._eventsRegistry?.emitter
        if (!emitter?.messenger.hasSubscribersForChannel(eventName)) {
            return false
        }
        instanceId ??= this.defaultEventInstanceId
        if (!emitter.messenger.hasSubscribers(eventName, instanceId)) { return false }
        return emitter.emitEvent(new StoreEvent(eventName, {
            source: this.name, scope: scope ?? this.defaultEventScope,
            instanceId, payload
        }))
    }

    /**
     * Formats the trace label according to the trace options.
     * @param label The original trace label.
     * @returns The formatted trace label.
     */
    protected traceLabelFormatter(label: string): string {
        if (this.traceOptions.prefixLabelWithName) {
            label = `${this._name}:${label}`
        }
        return label
    }
}