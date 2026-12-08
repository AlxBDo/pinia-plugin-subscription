import { describe, expectTypeOf, it } from 'vitest'
import StoreSubscriber from '../subscribers/StoreSubscriber'
import EnhancedStore from '../enhanced-store/EnhancedStore'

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
})
