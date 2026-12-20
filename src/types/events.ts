import type EventSubscriber from '../events/EventsSubscriber'
import type EventsEmitter from '../events/EventsEmitter'
import type StoresEventsSubscriptionsRegistry from '../events/StoresEventsSubscriptionsRegistry'
import type { Store } from 'pinia'


export interface Event {
    name: string
    payload?: EventPayload
    /** Identifies an unwrapped payload without interpreting its fields. */
    payloadFormat?: 'data' | 'error'
    /** Error associated with an error event. */
    error?: unknown
    scope?: string
    source?: string
}

export type EventConstructorOptions = Omit<Event, 'name'>

export type EventPayload<T = Record<string, unknown> | unknown[]> = T | (() => T)
export type EventPayloadFactory = Extract<EventPayload, () => unknown>

export interface EventPublisherOptions {
    source: string
    store?: Store
    scope?: string
}

export interface EventPublisher {
    emit(name: string, payload?: EventPayload): boolean
}

/** Object data, optionally constructed when an event is consumed. */
export type EventDetails = Record<string, unknown> | (() => Record<string, unknown>)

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