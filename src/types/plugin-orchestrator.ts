import type { Store } from "pinia"
import type { StoreOptions } from "./store"
import type { PluginExecutionOptions, PluginRuntimeEnvironment, StoreSubscriberInterface } from "./store-subscriber"
import type { TracerHandler } from "./trace"

export interface PluginOrchestratorOptions {
    /**
     * Tracer handler for the plugin subscriber.
     * Provided by a tracing package such as `pinia-plugin-subscription-devtools`; tracing is inactive without it.
     */
    tracerHandler?: TracerHandler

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
