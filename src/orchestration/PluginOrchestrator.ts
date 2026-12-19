import TraceableEmitter from "../tracing/TraceableEmitter"
import { PLUGIN, STORE, SUBSCRIBER } from "../dictionaries/plugin-subscription-event"
import { isEmpty } from "../utils/validation"
import { createEventsRegistry } from "../factories/events-registry"
import { traceGroups } from "../tracing/trace-groups"
import ExecutionPolicy from "./ExecutionPolicy"
import StoreHooksBinder from "../store-hooks/StoreHooksBinder"
import StoreHooksRegistry from "../store-hooks/StoreHooksRegistry"
import SubscriberScheduler from "./SubscriberScheduler"
import TraceGroupHelper from "../tracing/TraceGroupHelper"

import type { PiniaPluginContext, Store } from "pinia"
import type {
    PluginOrchestratorOptions,
    PluginSubscriptions
} from "../types/plugin-orchestrator"
import type { StoreMutationSubscription } from "../types/store-hooks"
import type { StoreSubscriberInterface } from "../types/store-subscriber"
import type { DebugPayload } from "../types/events"

/**
 * Sequences the subscribers of a store: for each one, consults the execution policy, schedules or runs it,
 * then delegates the subscriptions bookkeeping, delivery and action/mutation hooks to dedicated collaborators.
 */
export default class PluginOrchestrator extends TraceableEmitter {
    protected _eventsRegistry
    protected _name: string = 'PluginOrchestrator'
    private _actionExecutor: StoreHooksBinder
    private _deliverer: SubscriberScheduler
    private _groups: TraceGroupHelper
    private _options?: PluginOrchestratorOptions
    private _policy: ExecutionPolicy
    private _registry: StoreHooksRegistry
    private _subscribers: StoreSubscriberInterface[] = []
    private _subscriptions: PluginSubscriptions[] = []

    set subscribers(subscribers: StoreSubscriberInterface[]) {
        this.initializeSubscribers(subscribers)
    }

    get subscriptions(): PluginSubscriptions[] | undefined {
        if (!isEmpty(this._subscriptions)) {
            return this._subscriptions
        }
    }

    constructor(
        subscribers: StoreSubscriberInterface[],
        options?: PluginOrchestratorOptions
    ) {
        super({ prefixLabelWithName: true })
        this._eventsRegistry = options?.eventsRegistry ?? createEventsRegistry()
        this._options = options
        this.subscribers = subscribers

        const reporter = {
            trace: (...args: Parameters<TraceableEmitter['trace']>) => this.trace(...args),
            traceError: (...args: Parameters<TraceableEmitter['traceError']>) => this.traceError(...args),
            group: (action: 'start' | 'end', store: Store, payload: DebugPayload, label?: string) => {
                this.emit(store, `debug:group:${action}`, () => ({
                    ...(typeof payload === 'function' ? payload() : payload), label
                }))
            }
        }
        this._policy = new ExecutionPolicy(options)
        this._registry = new StoreHooksRegistry()
        this._groups = new TraceGroupHelper(options, reporter)
        this._deliverer = new SubscriberScheduler(this._policy, this._registry, this._groups, reporter, this._eventsRegistry)
        this._actionExecutor = new StoreHooksBinder(
            this._registry,
            this._groups,
            {
                emit: (store, event, payload) => this.emit(store, event, payload),
                hasEventSubscription: (store, eventName) => this.storeHasEventSubscription(store, eventName)
            },
            reporter
        )
    }

    /** @returns A promise settling once asynchronous hydration hooks are done, undefined when everything ran synchronously. */
    private executeSubscriber(context: PiniaPluginContext, subscriber: StoreSubscriberInterface): Promise<unknown> | undefined {
        const subscriberKey = this._deliverer.defineSubscriberKey(subscriber, context.store)

        if (this._deliverer.isSubscriberDelivered(context.store, subscriberKey)) {
            return
        }

        if (
            !subscriber.invoke(context, {
                eventsRegistry: this._eventsRegistry
            })) {
            return
        }
        this.emit(context.store, SUBSCRIBER.INVOKED, () => ({ subscriber: subscriber.name }))
        this._deliverer.markSubscriberDelivered(context.store, subscriberKey)
        let hydrateResult: void | Promise<void>

        try {
            hydrateResult = subscriber.hydrate?.(context)
        } catch (error) {
            this.traceError('subscriber:hydrate', error, context.store.$id)
            return
        }

        const runAfterHydration = (): Promise<unknown> | undefined => {
            try {
                const afterHydration = subscriber.afterHydration?.(context)
                if (afterHydration && typeof (afterHydration as Promise<void>).then === 'function') {
                    return (afterHydration as Promise<void>).catch(
                        error => this.traceError('subscriber:afterHydration', error, context.store.$id)
                    )
                }
            } catch (error) {
                this.traceError('subscriber:afterHydration', error, context.store.$id)
            }
        }

        let pending: Promise<unknown> | undefined

        if (hydrateResult && typeof (hydrateResult as Promise<void>).then === 'function') {
            pending = (hydrateResult as Promise<void>)
                .then(() => runAfterHydration())
                .catch(error => this.traceError('subscriber:hydrate', error, context.store.$id))
        } else {
            pending = runAfterHydration()
        }

        if (subscriber.subscriptions) {
            this._deliverer.subscriptionDelivery(context, subscriber.subscriptions)
        }

        if (subscriber.storeMutationSubscription) {
            this.registerMutationSubscription(subscriber, subscriber.storeMutationSubscription)
        }

        this.registerOnActionSubscription(subscriber, context)

        return pending
    }

    private executeSubscriberSafely(context: PiniaPluginContext, subscriber: StoreSubscriberInterface): Promise<unknown> | undefined {
        try {
            return this.executeSubscriber(context, subscriber)
        } catch (e) {
            this.traceError('subscriber:execute', e, context.store.$id, () => ({
                subscriber: subscriber.name,
            }))
        }
    }

    private initializeSubscribers(subscribers: StoreSubscriberInterface[]) {
        this._subscribers = subscribers.sort((a, b) => {
            const aOrder = this._options?.subscriberExecution?.[a.name]?.order
                ?? a?.execution?.order
                ?? 9
            const bOrder = this._options?.subscriberExecution?.[b.name]?.order
                ?? b?.execution?.order
                ?? 9

            return aOrder - bOrder
        })
    }

    /**
     * Invokes the plugin with the given Pinia plugin context, executing all relevant subscribers safely.
     * @param param0 The Pinia plugin context containing the store and options.
     * @param param0.store The Pinia store instance.
     * @param param0.options The options passed to the Pinia store.
     * @returns void
     */
    plugin({ store, options }: PiniaPluginContext) {
        if (!this._subscribers.length) {
            return
        }

        this._registry.initStoreRegistry(store)
        const subscribtions = {
            $onAction: [],
            $subscribe: [],
        }
        const pluginGroupId = traceGroups.plugin(store.$id)
        // The context is traced once subscribers ran: they may extend the store (e.g. parentsStores), and a redacted payload is a copy
        const contextPayload = () => ({
            groupId: pluginGroupId,
            subscribers: this._subscribers.map(subscriber => ({
                name: subscriber.name,
                execution: subscriber.execution,
                pluginOptions: subscriber.pluginOptions
            })),
            'hooks subscriptions': subscribtions,
            store,
            options
        })
        this.emit(store, PLUGIN.EXECUTION.START, () => ({ groupId: pluginGroupId }))

        this._registry.setTraces(store, { onAction: subscribtions.$onAction, onMutation: subscribtions.$subscribe })

        try {
            let hasDeferredSubscribers = false
            this._subscribers.forEach(
                subscriber => {
                    const subscriberKey = this._deliverer.defineSubscriberKey(subscriber, store)
                    const execution = this._policy.resolveExecution(subscriber)

                    if (this._deliverer.isSubscriberHandled(store, subscriberKey)) {
                        return
                    }

                    if (!this._policy.shouldInvoke(execution)) {
                        return
                    }

                    if (this._policy.shouldScheduleAfterHydration(execution)) {
                        hasDeferredSubscribers = true
                        this._deliverer.queueSubscriberExecution(
                            { store, options } as PiniaPluginContext,
                            subscriber,
                            subscriberKey,
                            (context, scheduled) => this.executeSubscriberSafely(context, scheduled)
                        )
                        return
                    }

                    this.executeSubscriber({ store, options } as PiniaPluginContext, subscriber)
                }
            )

            this._actionExecutor.executeStoreOnActionSubscription(store, hasDeferredSubscribers)
            if (this.storeHasEventSubscription(store, STORE.MUTATION)) {
                this._actionExecutor.hookStoreMutations(store)
            }
            this.registerStoreCleanup(store)
        } catch (error) {
            this.traceError('plugin:invoke', error, store.$id)
            this.emit(store, PLUGIN.EXECUTION.ERROR, () => ({ error }))
        }
        this.trace('context', store.$id, contextPayload)
        this.emit(store, PLUGIN.EXECUTION.END, () => ({ groupId: pluginGroupId }))
    }

    private registerMutationSubscription(subscriber: StoreSubscriberInterface, subscription: StoreMutationSubscription): void {
        const { store, callback } = subscription()

        if (!store || !callback) {
            return
        }

        this._registry.addMutationSubscription(store, callback, subscriber.name)
        this._actionExecutor.hookStoreMutations(store)
    }

    private registerOnActionSubscription(subscriber: StoreSubscriberInterface, context: PiniaPluginContext): void {
        const { store, callback } = subscriber?.storeOnActionSubscription?.(context) ?? {}

        if (!store || !callback) {
            return
        }

        this._registry.addOnActionSubscription(store, callback, subscriber.name)
    }

    private registerStoreCleanup(store: Store): void {
        this._registry.registerStoreCleanup(store, {
            onDispose: () => {
                this._deliverer.clearStore(store)
                this.emit(store, STORE.DISPOSE)
            },
            onError: error => this.traceError("store:dispose:error", error, store.$id)
        })
    }
}
