import StoreEvent from './StoreEvent'
import { publishEvent } from '../factories/event-publisher'
import { getStoreInstanceId } from '../utils/store'

import type { Store } from 'pinia'
import type { EventPayload, EventRegistry, StoreEventConstructorOptions } from '../types/events'

/** Event emission and error reporting for subscribers and store extensions. */
export default abstract class EventPublisherBase {
    protected abstract _name: string
    protected _eventsRegistry?: EventRegistry

    get name(): string { return this._name }

    protected emit(
        store: Store,
        event: string,
        payload?: EventPayload,
        options?: Pick<StoreEventConstructorOptions, 'payloadFormat' | 'error'>
    ): boolean {
        if (!this._eventsRegistry?.emitter.messenger.hasSubscribersForChannel(event)) { return false }
        return publishEvent(this._eventsRegistry, new StoreEvent(event, {
            payload, source: this.name, scope: store.$id, instanceId: getStoreInstanceId(store),
            payloadFormat: options?.payloadFormat ?? 'data', error: options?.error
        }))
    }

    protected storeHasEventSubscription(store: Store, eventName: string): boolean {
        const messenger = this._eventsRegistry?.emitter.messenger
        return !!messenger?.hasSubscribersForChannel(eventName)
            && messenger.hasSubscribers(eventName, getStoreInstanceId(store))
    }

    protected reportError(store: Store, name: string, error: unknown, payload?: EventPayload): void {
        const delivered = this.emit(store, name, payload, { payloadFormat: 'error', error })
        if (!delivered) { console.error(error) }
    }
}
