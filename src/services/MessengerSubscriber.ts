import MessengerProvider from './MessengerProvider'
import type Messenger from './Messenger'
import type {
    MessengerSubscriber as MessengerSubscriberInterface
} from '../types/messenger'



/**
 * Abstract class for subscribing to messenger events.
 * Manages subscriptions and provides a method to receive payloads.
 */
export default abstract class MessengerSubscriber extends MessengerProvider implements MessengerSubscriberInterface {
    get id(): string {
        return this._id;
    }


    constructor(
        messenger: Messenger,
        private readonly _id: string
    ) {
        super(messenger)
        this.messenger.registerSubscriber(this)
    }

    /**
     * overide this method to clear subscriptions
     */
    clear(): void {
        return
    }

    protected abstract consume(payload: unknown): void;

    protected abstract isCustomer(payload: unknown): boolean;

    /**
     * Receives a payload and processes it if there are matching subscriptions.
     * @param payload The payload to receive.
     */
    receive(payload: unknown): boolean {
        if (this.isCustomer(payload)) {
            this.consume(payload);
            return true
        }
        return false
    }

    protected subscribe(channel: string | undefined, scope?: string): void {
        this.messenger.addSubscriber(channel, this, scope);
    }

    /**
     * Unsubscribes from the messenger channel.
     */
    unsubscribe(): void {
        try {
            this.clear();
        } catch (error) {
            console.error('[MessengerSubscriber] Error unsubscribing:', error);
        }
    }
}