import type { Store } from "pinia"
import type { StoreOptions } from "./store"
import type { PluginExecutionOptions, PluginRuntimeEnvironment, StoreSubscriberInterface } from "./store-subscriber"
import type { EventRegistry } from "./events"

export interface PluginOrchestratorOptions {
    /** Shared event registry; create one per application or SSR request. */
    eventsRegistry?: EventRegistry
    /**
     * Maximum time (ms) a `hydration: 'defer'` subscriber keeps its trace group open while its
     * asynchronous hydration hooks are pending. Once elapsed, the group is closed and a
     * `subscriber:deferred:timeout` error is traced. Defaults to 2500.
     * @type {number | undefined}
     */
    deferredTraceGroupTimeout?: number

    /**
     * Runtime environment for the plugin subscriber.
     * @type {PluginRuntimeEnvironment | undefined}
     */
    runtimeEnvironment?: PluginRuntimeEnvironment

    /**
     * Execution options for individual subscribers of the plugin.
     * This allows specifying different execution configurations for different subscribers.
     * @type {Record<string, PluginExecutionOptions> | undefined}
     */
    subscriberExecution?: Record<string, PluginExecutionOptions>
}

export interface PluginOrchestrator {
    stores?: Store[]
    subscription: StoreSubscriberInterface
    subscriptionOptions?: StoreOptions
}

export type PluginSubscriptions = Record<string, PluginOrchestrator>
