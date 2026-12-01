import { MessengerSubscriber } from '../services/messengerProvider'
import EventSubscription from './EventsSubscription';
import type { EventSubscription as EventSubscriptionInterface, StoreEvent, StoreEventConstructorOptions } from '../types/events';
import type Messenger from '../services/Messenger'
import type { MessengerSubscriber as MessengerSubscriberInterface } from '../types/messenger';


/**
 * Abstract class for subscribing to events.
 * Manages event subscriptions and provides methods to consume events.
 */
export default class EventsSubscriber extends MessengerSubscriber implements MessengerSubscriberInterface {
    private _subscriptions: EventSubscriptionInterface[] = [];
    private _subscriptionsToConsume: EventSubscriptionInterface[] = [];
    private _channels = new Map<string | undefined, Set<string | undefined>>();
    private _active = true;


    constructor(
        messenger: Messenger,
        id: string
    ) {
        super(messenger, id)
    }


    set subscriptions(subscriptions: EventSubscriptionInterface[]) {
        this.clear();
        this._subscriptions = [...subscriptions];
        this._subscriptions.forEach(subscription => this.register(subscription));
    }


    /**
     * Adds a new subscription for the specified event.
     * @param eventName The name of the event to subscribe to.
     * @param consumer The function to be called when the event is emitted.
     * @param options Additional options for the subscription, excluding the event name.
     */
    addSubscription(eventName: string, consumer: (...args: any[]) => void, options?: StoreEventConstructorOptions): void {
        try {
            const subscription = new EventSubscription(eventName, consumer, options);
            this._subscriptions.push(subscription);
            this.register(subscription);
        } catch (error) {
            console.error('[EventsSubscriber] Error adding subscription:', error);
        }
    }

    /**
     * Clears all subscriptions.
     */
    override clear(): void {
        this._channels.forEach((scopes, channel) => {
            scopes.forEach(scope => this.messenger.removeSubscriber(channel, this, scope));
        });
        this._channels.clear();
        this._subscriptions = [];
        this._subscriptionsToConsume = [];
    }

    override unsubscribe(): void {
        this._active = false;
        super.unsubscribe();
    }

    private register(subscription: EventSubscriptionInterface): void {
        if (!this._active) return;
        const channel = subscription.name;
        const scope = subscription.instanceId || undefined;
        let scopes = this._channels.get(channel);
        if (!scopes) {
            scopes = new Set();
            this._channels.set(channel, scopes);
        }
        if (!scopes.has(scope)) {
            scopes.add(scope);
            this.subscribe(channel, scope);
        }
    }

    /**
     * Consumes all subscriptions that match the specified event.
     * @param event The event to consume.
     */
    protected consume(event: StoreEvent): void {
        try {
            this._subscriptionsToConsume.forEach(sub => sub.consume(event));
        } catch (error) {
            console.error('[EventsSubscriber] Error consuming event:', error);
        }
        this._subscriptionsToConsume = [];
    }

    protected isCustomer(event: StoreEvent): boolean {
        this.initSubscriptionsToConsume(event);
        return this._subscriptionsToConsume.length > 0;
    }

    protected initSubscriptionsToConsume(event: StoreEvent): void {
        this._subscriptionsToConsume = this._subscriptions.filter(sub => {
            try {
                return sub.subscribed(event);
            } catch (error) {
                console.error('[EventsSubscriber] Error checking subscription:', error);
                return false;
            }
        });
    }
}