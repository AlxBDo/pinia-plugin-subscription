import type { MessengerSubscriber } from '../types/messenger'

function channelsFor(channel: string): Array<string | undefined> {
    return channel.startsWith('debug:') ? [channel, 'debug:*', undefined] : [channel, undefined]
}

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

    hasUnscopedSubscribers(channel: string): boolean {
        return !!this._subscribers.get(channel)?.get(undefined)?.size
            || (channel.startsWith('debug:') && !!this._subscribers.get('debug:*')?.get(undefined)?.size)
            || !!this._subscribers.get(undefined)?.get(undefined)?.size
    }

    hasSubscribers(channel: string, scope?: string): boolean {
        return channelsFor(channel).some(key => {
            const scopes = this._subscribers.get(key)
            return !!scopes?.get(undefined)?.size || (scope !== undefined && !!scopes?.get(scope)?.size)
        })
    }

    hasSubscribersForChannel(channel: string): boolean {
        return channelsFor(channel).some(key => !!this._subscribers.get(key)?.size)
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
    send(channel: string, payload: unknown, scope?: string): boolean {
        const recipients = new Set<MessengerSubscriber>()
        for (const key of channelsFor(channel)) {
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
        let delivered = false
        ordered.forEach(subscriber => { if (subscriber.receive(payload)) { delivered = true } })
        return delivered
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