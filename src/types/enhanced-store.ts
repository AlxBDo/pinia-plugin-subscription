import type { PluginOptions } from "./plugin"
import type { PluginOrchestratorOptions } from "./plugin-orchestrator"
import type { StoreOptions } from "./store"
import type { Tracer } from "./trace"

export interface PluginStoreOptions {
    /**
     * Store options for the plugin subscriber.
     * @type {StoreOptions}
     */
    storeOptions?: StoreOptions
}

export type EnhancedStoreOptions = Omit<PluginOrchestratorOptions, 'createTracer'>
    & Omit<Partial<PluginOptions>, 'createTracer'>
    & {
        createTracer?: () => Tracer
        storeOptions?: StoreOptions
    }
