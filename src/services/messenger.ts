import type { MessengerSubscriber } from '../types/messenger'


export default class Messenger {
    private _subscribers = new Map<string | undefined, Map<string | undefined, Set<MessengerSubscriber>>>()
    private _subscriberOrder = new WeakMap<MessengerSubscriber, number>()
    private _nextSubscriberOrder = 0

    registerSubscriber(subscriber: MessengerSubscriber): void {
        if (!this._subscriberOrder.has(subscriber)) {
            this._subscriberOrder.set(subscriber, this._nextSubscriberOrder++)
        }
    }

    /**
     * Adds a subscriber.
     * @param channel The event name, or undefined for all events.
     * @param subscriber The subscriber to add.
     * @param scope The instance to receive events for, or undefined for all instances.
     */
    addSubscriber(channel: string | undefined, subscriber: MessengerSubscriber, scope?: string): void {
        this.registerSubscriber(subscriber)
        let scopes = this._subscribers.get(channel)
        if (!scopes) {
            scopes = new Map()
            this._subscribers.set(channel, scopes)
        }
        let subscribers = scopes.get(scope)
        if (!subscribers) {
            subscribers = new Set()
            scopes.set(scope, subscribers)
        }
        subscribers.add(subscriber)
    }

    /**
     * Clears all subscribers.
     */
    clearSubscribers(): void {
        const subscribers = new Set<MessengerSubscriber>()
        this._subscribers.forEach(scopes => scopes.forEach(group => group.forEach(subscriber => subscribers.add(subscriber))))
        subscribers.forEach(subscriber => subscriber.clear())
        this._subscribers.clear()
    }

    /**
     * Sends a payload to all subscribers.
     * @param channel The event name.
     * @param payload The payload to send.
     * @param scope The instance the event concerns.
     */
    send(channel: string, payload: unknown, scope?: string): void {
        const recipients = new Set<MessengerSubscriber>()
        for (const key of [channel, undefined]) {
            const scopes = this._subscribers.get(key)
            if (!scopes) continue
            scopes.get(undefined)?.forEach(subscriber => recipients.add(subscriber))
            if (scope !== undefined) {
                scopes.get(scope)?.forEach(subscriber => recipients.add(subscriber))
            }
        }
        const ordered = [...recipients]
        if (ordered.length > 1) {
            ordered.sort((a, b) => this._subscriberOrder.get(a)! - this._subscriberOrder.get(b)!)
        }
        ordered.forEach(subscriber => subscriber.receive(payload))
    }

    /**
     * Removes a subscriber.
     * @param channel The event name.
     * @param subscriber The subscriber to remove.
     * @param scope The subscribed instance.
     */
    removeSubscriber(channel: string | undefined, subscriber: MessengerSubscriber, scope?: string): void {
        const scopes = this._subscribers.get(channel)
        const subscribers = scopes?.get(scope)
        if (!scopes || !subscribers) return
        subscribers.delete(subscriber)
        if (subscribers.size === 0) scopes.delete(scope)
        if (scopes.size === 0) this._subscribers.delete(channel)
    }
}

export const PluginMessenger = new Messenger()