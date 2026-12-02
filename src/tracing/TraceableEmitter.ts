import StoreEvent from '../events/StoreEvent'
import { getStoreInstanceId } from '../utils/store'

import type { Store } from "pinia"
import type { TracePayload, Tracer } from '../types/trace'
import type { EventRegistry } from '../types/events'


/**
 * Abstract class for Plugin implementations.
 */
export default abstract class TraceableEmitter {
    protected abstract _name: string
    protected _eventsRegistry?: EventRegistry
    protected traceOptions = { prefixLabelWithName: false }
    /**
     * Tracer for structured logging and debugging.
     */
    protected _tracer?: Tracer


    get name(): string {
        return this._name
    }

    /** Returns the structured trace emitter, if tracing is enabled. */
    get tracer(): Tracer | undefined {
        return this._tracer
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
    protected emit(store: Store, event: string, payload?: () => any): void {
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
        return this._eventsRegistry?.subscriptionsRegistry.has(store, eventName) ?? false
    }

    /**
     * Emits a structured trace event.
     * Prefer the factory form for `payload`: it is only resolved when consumed.
     * @param label The label for the trace event.
     * @param scope Optional scope for the trace event.
     * @param payload Optional payload for the trace event.
     * @param namespace Optional namespace for the trace event.
     */
    protected trace(label: string, scope?: string, payload?: TracePayload, namespace?: string): void {
        if (this.tracer) {
            label = this.traceLabelFormatter(label)
            this.tracer.debug(label, namespace ?? label.toLowerCase(), payload, scope)
        }
    }

    /**
     * Emits a structured error event, or reports it with `console.error` when tracing is disabled.
     * @param label The label for the error event.
     * @param error The error object.
     * @param scope Optional scope for the error event.
     * @param payload Optional payload for the error event.
     * @param namespace Optional namespace for the error event.
     */
    protected traceError(label: string, error: unknown, scope?: string, payload?: TracePayload, namespace?: string): void {
        if (this.tracer) {
            label = this.traceLabelFormatter(label)
            this.tracer.error(label, namespace ?? label.toLowerCase(), error, payload, scope)
        } else {
            console.error(error)
        }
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