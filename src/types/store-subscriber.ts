import type { PiniaPluginContext } from "pinia";
import type EnhancedStore from "../enhanced-store/EnhancedStore";
import type { EnhancedStoreOptions } from "./enhanced-store";
import type { PluginOptions } from "./plugin";
import type { PluginSubscriptions } from "./plugin-orchestrator";
import type { StoreMutationSubscription, StoreOnActionSubscription } from "./store-hooks";
import type { Tracer } from "./trace";

type StoreConstructor<Instance extends EnhancedStore> = typeof EnhancedStore & {
    prototype: Instance
}

export type PluginHydrationScheduler = (callback: () => void) => void

export type PluginHydrationTiming = 'defer' | 'immediate'

export type PluginRuntimeEnvironment = 'client' | 'server'

export type PluginExecutionEnvironment = PluginRuntimeEnvironment | 'both'

export interface PluginExecutionOptions {
    /**
     * Execution environment for the plugin subscriber.
     * @type {PluginExecutionEnvironment | undefined}
     */
    environment?: PluginExecutionEnvironment
    /**
     * Hydration timing for the plugin subscriber.
     * @type {PluginHydrationTiming | undefined}
     */
    hydration?: PluginHydrationTiming
    /**
     * Order of execution for the plugin subscriber.
     * Lower numbers are executed first.
     * @type {number | undefined}
     */
    order?: number
}

export interface StoreSubscriberInterface {
    /**
     * Execution options for the plugin subscriber.
     * This determines how and when the plugin subscriber should be executed.
     */
    execution?: PluginExecutionOptions

    /**
     * Function to hydrate the plugin subscriber.
     * This is typically called during the hydration phase of the application.
     */
    hydrate?: (context: PiniaPluginContext) => void | Promise<void>

    /**
     * Scheduler for the hydration of the plugin subscriber.
     * This allows controlling when the hydration should occur.
     */
    hydrationScheduler?: PluginHydrationScheduler

    /**
     * Function to invoke the plugin subscriber.
     * Returns a boolean indicating whether the invocation was successful.
     */
    invoke: StoreSubscriberInvoke

    /**
     * Name of the plugin subscriber.
     */
    name: string

    /**
     * Options the plugin subscriber was created with (used for tracing).
     */
    pluginOptions?: EnhancedStoreOptions

    /**
     * Subscription for store actions.
     * This is typically used to listen for and respond to actions dispatched in the store.
     */
    storeOnActionSubscription?: StoreOnActionSubscription

    /**
     * Subscription for store mutations.
     * This is typically used to listen for and respond to mutations committed in the store.
     */
    storeMutationSubscription?: StoreMutationSubscription

    /**
     * Subscriptions for the plugin subscriber.
     * This is typically used to manage and respond to various plugin-specific events or changes.
     */
    subscriptions?: PluginSubscriptions

    /**
     * Tracer for the plugin subscriber.
     * This is typically used for tracing and debugging purposes.
     */
    tracer?: Tracer

    /**
     * Callback to be executed after the hydration of the plugin subscriber.
     * This is typically used to perform any post-hydration logic.
     */
    afterHydration?: (context: PiniaPluginContext) => void | Promise<void>
}

export type StoreSubscriberInvoke = (context: PiniaPluginContext, pluginOptions?: PluginOptions) => boolean

export type CreateInstance<Instance extends EnhancedStore> =
    | StoreConstructor<Instance>
    | ((store: PiniaPluginContext['store'], options: EnhancedStoreOptions) => Instance | undefined)