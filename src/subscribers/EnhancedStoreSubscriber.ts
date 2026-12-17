import StoreSubscriber from "./StoreSubscriber"
import type { CreateInstance } from "../types/store-subscriber";
import type EnhancedStore from "../enhanced-store/EnhancedStore"
import type {
    PluginExecutionOptions,
    PluginHydrationScheduler
} from "../types/plugin"

interface EnhancedStoreSubscriberOptions {
    executionOptions?: PluginExecutionOptions
    hydrationScheduler?: PluginHydrationScheduler
}

export default class EnhancedStoreSubscriber<Instance extends EnhancedStore> extends StoreSubscriber<Instance> {
    constructor(
        protected _name: string,
        createInstanceFunction: CreateInstance<Instance>,
        options?: EnhancedStoreSubscriberOptions

    ) {
        super(createInstanceFunction)
        this.execution = options?.executionOptions
        this.hydrationScheduler = options?.hydrationScheduler
    }

}