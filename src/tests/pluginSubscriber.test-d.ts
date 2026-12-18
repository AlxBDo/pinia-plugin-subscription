import { describe, expectTypeOf, it } from 'vitest'
import StoreSubscriber from '../subscribers/StoreSubscriber'
import EnhancedStore from '../enhanced-store/EnhancedStore'
import type {
    EnhancedStoreOptions,
    PluginOrchestratorOptions,
    StoreMutationSubscription,
    StoreSubscriberInterface
} from '../types'
import type { EnhancedStoreOptions as OwnedEnhancedStoreOptions } from '../types/enhanced-store'
import type { PluginOrchestratorOptions as OwnedPluginOrchestratorOptions } from '../types/plugin-orchestrator'
import type { StoreMutationSubscription as OwnedStoreMutationSubscription } from '../types/store-hooks'
import type { StoreSubscriberInterface as OwnedStoreSubscriberInterface } from '../types/store-subscriber'

class CustomStore extends EnhancedStore {
    getCustomValue(): string {
        return 'custom'
    }
}

class Subscriber extends StoreSubscriber<CustomStore> {
    protected _name: string = 'Subscriber'

    constructor() {
        super(CustomStore)
    }
}

describe('StoreSubscriber class constructor types', () => {
    it('preserves the custom store instance type', () => {
        expectTypeOf<ReturnType<Subscriber['getStoreInstance']>>()
            .toEqualTypeOf<CustomStore | undefined>()
    })

    it('preserves public exports after grouping types by owner', () => {
        expectTypeOf<EnhancedStoreOptions>().toEqualTypeOf<OwnedEnhancedStoreOptions>()
        expectTypeOf<PluginOrchestratorOptions>().toEqualTypeOf<OwnedPluginOrchestratorOptions>()
        expectTypeOf<StoreMutationSubscription>().toEqualTypeOf<OwnedStoreMutationSubscription>()
        expectTypeOf<StoreSubscriberInterface>().toEqualTypeOf<OwnedStoreSubscriberInterface>()
    })
})
