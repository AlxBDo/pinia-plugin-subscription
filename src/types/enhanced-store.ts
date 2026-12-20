import type { PluginOptions } from "./plugin"
import type { PluginOrchestratorOptions } from "./plugin-orchestrator"
import type { StoreOptions } from "./store"

export interface PluginStoreOptions {
    /**
     * Store options for the plugin subscriber.
     * @type {StoreOptions}
     */
    storeOptions?: StoreOptions
}

export type EnhancedStoreOptions = PluginOrchestratorOptions
    & Partial<PluginOptions>
    & {
        storeOptions?: StoreOptions
    }
