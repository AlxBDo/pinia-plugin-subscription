import { getStoreInstanceScopedKey } from "../utils/store"
import { isEmpty } from "../utils/validation"

import type { PiniaPluginContext, Store } from "pinia"
import type { AnyObject } from "../types"
import type { EventReporter } from "../types/orchestration-events"
import type {
    PluginOrchestrator,
    PluginSubscriptions
} from "../types/plugin-orchestrator"
import type { StoreSubscriberInterface } from "../types/store-subscriber"
import type ExecutionPolicy from "./ExecutionPolicy"
import type StoreHooksRegistry from "../store-hooks/StoreHooksRegistry"
import type OperationLifecycle from "./OperationLifecycle"
import type { Operation } from "../types/operation"
import type { EventRegistry } from "../types/events"

interface StoreSchedulingState {
    subscribersDelivered: Set<string>
    subscribersScheduled: Set<string>
    subscriptionsDelivered: Set<string>
    subscriptionsScheduled: Set<string>
}

/** Delivers subscriptions to plugins and tracks which subscribers/subscriptions already ran or are scheduled. */
export default class SubscriberScheduler {
    private _operations: OperationLifecycle
    private _eventsRegistry: EventRegistry
    private _policy: ExecutionPolicy
    private _registry: StoreHooksRegistry
    private _reporter: EventReporter
    private _stores: WeakMap<Store, StoreSchedulingState> = new WeakMap()

    constructor(
        policy: ExecutionPolicy,
        registry: StoreHooksRegistry,
        operations: OperationLifecycle,
        reporter: EventReporter,
        eventsRegistry: EventRegistry
    ) {
        this._policy = policy
        this._registry = registry
        this._operations = operations
        this._reporter = reporter
        this._eventsRegistry = eventsRegistry
    }

    clearStore(store: Store): void {
        this._stores.delete(store)
    }

    defineSubscriberKey(subscriber: StoreSubscriberInterface, store: Store): string {
        return getStoreInstanceScopedKey(subscriber.name, store)
    }

    defineSubscriptionKey(pluginName: string, store: Store): string {
        return getStoreInstanceScopedKey(pluginName, store)
    }

    isSubscriberDelivered(store: Store, subscriberKey: string): boolean {
        return this.getStoreState(store).subscribersDelivered.has(subscriberKey)
    }

    /** A subscriber is handled once it ran or while its deferred run is scheduled. */
    isSubscriberHandled(store: Store, subscriberKey: string): boolean {
        const state = this.getStoreState(store)
        return state.subscribersDelivered.has(subscriberKey) || state.subscribersScheduled.has(subscriberKey)
    }

    markSubscriberDelivered(store: Store, subscriberKey: string): void {
        this.getStoreState(store).subscribersDelivered.add(subscriberKey)
    }

    isSubscriptionScheduled(store: Store, subscriptionKey: string): boolean {
        return this.getStoreState(store).subscriptionsScheduled.has(subscriptionKey)
    }

    /**
     * Schedules the subscriber execution once the store is hydrated.
     * Reports execution boundaries until asynchronous hydration hooks settle.
     */
    queueSubscriberExecution(
        context: PiniaPluginContext,
        subscriber: StoreSubscriberInterface,
        subscriberKey: string,
        execute: (context: PiniaPluginContext, subscriber: StoreSubscriberInterface) => Promise<unknown> | undefined
    ): void {
        const scheduler = this._policy.resolveHydrationScheduler(subscriber)

        this.getStoreState(context.store).subscribersScheduled.add(subscriberKey)
        scheduler(() => {
            if (this._registry.isDisposed(context.store)) {
                return
            }
            this.getStoreState(context.store).subscribersScheduled.delete(subscriberKey)

            const operation: Operation = { kind: 'subscriber:deferred', subscriber: subscriber.name, sequence: this._operations.nextSeq() }
            this._operations.start(operation, context.store, () => ({ subscriber: subscriber.name }))
            const end = () => this._operations.end(operation, context.store)
            let pending: Promise<unknown> | undefined
            try {
                pending = execute(context, subscriber)
            } finally {
                if (pending) {
                    this._operations.closeWhenSettled(pending, end, context.store, subscriber.name)
                } else {
                    end()
                }
            }
        })
    }

    subscriptionDelivery(
        context: PiniaPluginContext,
        pluginSubscriptions: PluginSubscriptions
    ): void {
        const state = this.getStoreState(context.store)
        Object.entries(pluginSubscriptions).forEach(([pluginName, pluginSubscription]) => {
            const subscriptionKey = this.defineSubscriptionKey(pluginName, context.store)
            const execution = this._policy.resolveExecution(pluginSubscription.subscription)

            if (
                state.subscriptionsDelivered.has(subscriptionKey)
                || state.subscriptionsScheduled.has(subscriptionKey)
            ) {
                return
            }

            if (!this._policy.shouldInvoke(execution)) {
                return
            }

            if (this._policy.shouldScheduleAfterHydration(execution)) {
                const scheduler = this._policy.resolveHydrationScheduler(pluginSubscription.subscription)

                state.subscriptionsScheduled.add(subscriptionKey)
                scheduler(() => {
                    if (this._registry.isDisposed(context.store)) {
                        return
                    }
                    this.getStoreState(context.store).subscriptionsScheduled.delete(subscriptionKey)
                    this.subscriptionDeliverySafely(context, pluginName, pluginSubscription)
                })
                return
            }

            this.subscriptionDeliverySafely(context, pluginName, pluginSubscription)
        })
    }

    subscriptionDeliverySafely(
        { store, options }: PiniaPluginContext,
        pluginName: string,
        pluginSubscription: PluginOrchestrator
    ): void {
        try {
            const state = this.getStoreState(store)
            if (state.subscriptionsDelivered.has(this.defineSubscriptionKey(pluginName, store))) {
                return
            }

            const { subscription, subscriptionOptions, stores } = pluginSubscription

            this._reporter.emit(store, 'subscription:delivery', () => ({
                operation: { kind: 'plugin' },
                pluginName,
                subscription,
                subscriptionOptions
            }))

            const pluginOptions = {
                storeOptions: { ...(options?.storeOptions ?? {}), ...subscriptionOptions }
            }

            subscription.invoke(
                { store, options: { ...options, ...pluginOptions } } as PiniaPluginContext,
                { eventsRegistry: this._eventsRegistry }
            )
            state.subscriptionsDelivered.add(this.defineSubscriptionKey(pluginName, store))

            if (!isEmpty(stores)) {
                stores?.forEach(
                    store => subscription.invoke({
                        store,
                        options: {
                            ...options,
                            ...pluginOptions,
                            ...((store as AnyObject)?.storeOptions ?? {})
                        }
                    } as PiniaPluginContext, { eventsRegistry: this._eventsRegistry })
                )
            }
        } catch (e) {
            this._reporter.reportError(store, 'subscription:delivery', e, () => ({ operation: { kind: 'plugin' } }))
        }
    }

    private getStoreState(store: Store): StoreSchedulingState {
        let state = this._stores.get(store)
        if (!state) {
            state = {
                subscribersDelivered: new Set(),
                subscribersScheduled: new Set(),
                subscriptionsDelivered: new Set(),
                subscriptionsScheduled: new Set()
            }
            this._stores.set(store, state)
        }

        return state
    }
}
