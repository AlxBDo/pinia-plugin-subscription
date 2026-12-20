import EventSubscription from './EventsSubscription'
import EventPublisherBase from './EventPublisherBase'

import type EventSubscriber from '../events/EventsSubscriber'
import type { StoreEvent, StoreEventConstructorOptions } from '../types/events'


export default abstract class EventSubscriberBase extends EventPublisherBase {
    protected _eventsSubscriber: EventSubscriber | undefined

    /**
     * Initializes the event subscriber with the given ID and optional event subscriptions.
     * @param id The identifier for the event subscriber.
     * @param eventSubscriptions Optional array of event subscriptions to initialize the subscriber with.
     * @returns void
     */
    protected initEventsSubscriber(
        id: string,
        eventSubscriptions?: EventSubscription[]
    ): void {
        const subscriber = this._eventsRegistry?.createSubscriber(id, eventSubscriptions)
        if (!subscriber) {
            return
        }
        this._eventsSubscriber = subscriber
    }

    /**
     * Adds a subscription for store events.
     * @param eventName The name of the event to subscribe to.
     * @param consumer The consumer function to handle the event.
     * @param options Optional event options.
     */
    protected addEventSubscription(
        eventName: string,
        consumer: (event: StoreEvent) => void | Promise<void>,
        options?: StoreEventConstructorOptions,
    ): void {
        if (!this._eventsSubscriber) {
            this.initEventsSubscriber(options?.scope ?? this._name, [new EventSubscription(eventName, consumer, options)])
            return
        }

        this._eventsSubscriber.addSubscription(eventName, consumer, options)
    }
}