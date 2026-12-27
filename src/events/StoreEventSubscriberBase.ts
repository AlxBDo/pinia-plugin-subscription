import EventSubscription from './EventsSubscription'
import { STORE } from '../dictionaries/plugin-subscription-event'
import EventSubscriberBase from './EventSubscriberBase'
import { getStoreInstanceId } from '../utils/store'

import type { Store } from "pinia"
import type { StoreEvent, StoreEventConstructorOptions } from '../types/events'


export default abstract class StoreEventSubscriberBase extends EventSubscriberBase {
    protected abstract _store: Store
    private _registeredEvents = new Set<string>()
    private _disposeCallbacks: ((store: Store) => void)[] = []

    private registerStoreEvent(eventName: string): void {
        if (!this._registeredEvents.has(eventName) && this._eventsRegistry) {
            this._registeredEvents.add(eventName)
            this._eventsRegistry.subscriptionsRegistry.add(this._store, eventName)
        }
    }

    protected override addEventSubscription(
        eventName: string,
        consumer: (event: StoreEvent) => void | Promise<void>,
        options?: StoreEventConstructorOptions,
    ): void {
        this.registerStoreEvent(eventName)
        super.addEventSubscription(eventName, consumer, {
            ...(options ?? {}),
            scope: options?.scope ?? this._store.$id,
            instanceId: getStoreInstanceId(this._store)
        })
    }

    protected override initEventsSubscriber(
        id: string,
        eventSubscriptions?: EventSubscription[]
    ): void {
        eventSubscriptions?.forEach(sub => {
            if (!sub.scope) {
                sub.instanceId = getStoreInstanceId(this._store)
            }
            this.registerStoreEvent(sub.name)
        })

        this.onDispose(() => {
            try {
                this._eventsSubscriber?.unsubscribe()
            } finally {
                this._registeredEvents.forEach(name => this._eventsRegistry?.subscriptionsRegistry.remove(this._store, name))
                this._registeredEvents.clear()
            }
        })
        super.initEventsSubscriber(id, eventSubscriptions)
    }

    /**
     * Registers a callback to be invoked when the specified store is disposed.
     * @param store The store to watch for disposal.
     * @param callback The callback to invoke on store disposal.
     */
    protected onDispose(callback: (store: Store) => void) {
        this._disposeCallbacks.push(callback)
    }

    protected cleanupStore(): void {
        const callbacks = this._disposeCallbacks.splice(0)
        callbacks.forEach(callback => {
            try {
                callback(this._store)
            } catch (error) {
                this.reportError(this._store, `debug:${this.name.toLowerCase()}:store:dispose:callback:error`, error)
            }
        })
    }

    protected onStoreDispose() {
        if (this._disposeCallbacks.length === 0) {
            return
        }

        this.addEventSubscription(
            STORE.DISPOSE,
            () => this.cleanupStore(),
            { scope: this._store.$id }
        )
    }
}