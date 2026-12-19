import type EventSubscriber from '../events/EventsSubscriber'
import type EventsEmitter from '../events/EventsEmitter'
import type StoresEventsSubscriptionsRegistry from '../events/StoresEventsSubscriptionsRegistry'


export interface Event {
    name: string
    payload?: EventPayload
    scope?: string
    source?: string
}

export type EventConstructorOptions = Omit<Event, 'name'>

export type EventPayload<T = Record<string, unknown> | unknown[]> = T | (() => T)
export type EventPayloadFactory = Extract<EventPayload, () => unknown>

/** Deferred data attached to diagnostic events. */
export type DebugPayload = Record<string, unknown> | (() => Record<string, unknown>)

export interface EventRegistry {
    emitter: EventsEmitter
    createSubscriber: EventsSubscriberFactory
    subscriptionsRegistry: StoresEventsSubscriptionsRegistry
}

export interface EventSubscription extends Partial<StoreEvent> {
    consume: (event: Event | StoreEvent) => void
    subscribed: (event: Event | StoreEvent) => boolean
}

export type EventsSubscriberFactory = (id: string, eventSubscriptions?: EventSubscription[]) => EventSubscriber

export interface StoreEvent extends Event {
    instanceId?: string
}

export type StoreEventConstructorOptions = Omit<StoreEvent, 'name'>