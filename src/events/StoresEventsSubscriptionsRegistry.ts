import type { Store } from "pinia";

/**
 * Registry for managing store event subscriptions.
 */
export default class StoresEventsSubscriptionsRegistry {
    private subscriptions: Map<Store, Map<string, number>> = new Map();


    /**
     * Adds a subscription for the given store and event.
     * @param store The store to add the subscription for.
     * @param event The event to subscribe to.
     */
    public add(store: Store, event: string): void {
        if (!this.subscriptions.has(store)) {
            this.subscriptions.set(store, new Map());
        }
        const events = this.subscriptions.get(store)!
        events.set(event, (events.get(event) ?? 0) + 1)
    }

    /**
     * Clears all subscriptions for the given store, or all subscriptions if no store is specified.
     * @param store The store to clear subscriptions for, or undefined to clear all subscriptions.
     */
    public clear(store?: Store): void {
        if (store) {
            this.subscriptions.delete(store);
        } else {
            this.subscriptions.clear();
        }
    }

    /**
     * Checks if a subscription exists for the given store and event.
     * @param store The store to check the subscription for.
     * @param event The event to check the subscription for.
     * @returns True if the subscription exists, false otherwise.
     */
    public has(store: Store, event: string): boolean {
        return this.subscriptions.has(store) && this.subscriptions.get(store)!.has(event);
    }

    /**
     * Removes a subscription for the given store and event.
     * @param store The store to remove the subscription for.
     * @param event The event to unsubscribe from.
     */
    public remove(store: Store, event: string): void {
        if (this.subscriptions.has(store)) {
            const events = this.subscriptions.get(store)!
            const count = events.get(event) ?? 0
            if (count > 1) {
                events.set(event, count - 1)
            } else {
                events.delete(event)
            }
            if (events.size === 0) {
                this.subscriptions.delete(store);
            }
        }
    }
}