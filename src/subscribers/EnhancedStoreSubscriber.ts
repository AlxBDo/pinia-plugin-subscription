import StoreSubscriber from "./StoreSubscriber"
import type EnhancedStore from "../enhanced-store/EnhancedStore"
import type {
    CreateInstance,
    PluginExecutionOptions,
    PluginHydrationScheduler
} from "../types/store-subscriber"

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