import EventSubscription from './EventsSubscription'
import { STORE } from '../dictionaries/plugin-subscription-event'
import EventSubscriberBase from './EventSubscriberBase'
import { getStoreInstanceId } from '../utils/store'

import type { Store } from "pinia"
import type { StoreEvent, StoreEventConstructorOptions } from '../types/events'


const storesOnDisposeCallbacks: WeakMap<Store, ((store: Store) => void)[]> = new WeakMap()


export default abstract class StoreEventSubscriberBase extends EventSubscriberBase {
    protected abstract _store: Store
    private _registeredEvents = new Set<string>()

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

        super.initEventsSubscriber(id, eventSubscriptions)
        this.onDispose(() => {
            this._eventsSubscriber?.unsubscribe()
            this._registeredEvents.forEach(name => this._eventsRegistry?.subscriptionsRegistry.remove(this._store, name))
            this._registeredEvents.clear()
        })
    }

    /**
     * Registers a callback to be invoked when the specified store is disposed.
     * @param store The store to watch for disposal.
     * @param callback The callback to invoke on store disposal.
     */
    protected onDispose(callback: (store: Store) => void) {
        if (!storesOnDisposeCallbacks.has(this._store)) {
            storesOnDisposeCallbacks.set(this._store, [])
        }
        storesOnDisposeCallbacks.get(this._store)?.push(callback)
    }

    protected onStoreDispose() {
        const callbacks = storesOnDisposeCallbacks.get(this._store)
        if (!callbacks || callbacks.length === 0) {
            return
        }

        this.addEventSubscription(
            STORE.DISPOSE,
            () => {
                callbacks?.forEach(callback => {
                    try {
                        callback?.(this._store)
                    } catch (error) {
                        this.reportError(this._store, `debug:${this.name.toLowerCase()}:store:dispose:callback:error`, error)
                    }
                })
            },
            { scope: this._store.$id }
        )
    }
}