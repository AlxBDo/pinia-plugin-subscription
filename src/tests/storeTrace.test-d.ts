import { describe, expectTypeOf, it } from 'vitest'
import StoreSubscriber from '../subscribers/StoreSubscriber'
import EnhancedStore from '../enhanced-store/EnhancedStore'
import type { StoreEvent } from '../types/events'

class TraceStore extends EnhancedStore {
    report(): void {
        this.emit(this._store, 'debug:test')
        this.reportError(this._store, 'debug:test', new Error('failure'))
    }

    observe(): void {
        this.addEventSubscription('test', event => {
            expectTypeOf(event).toEqualTypeOf<StoreEvent>()
            // @ts-expect-error Event payloads can be absent or data instead of a function.
            event.payload()
            // @ts-expect-error Arbitrary event properties are not available.
            event.missing
        })
        this.addEventSubscription('test', async event => {
            expectTypeOf(event).toEqualTypeOf<StoreEvent>()
        })
    }
}

class TraceSubscriber extends StoreSubscriber<TraceStore> {
    protected _name = 'trace'

    observe(): void {
        this.addEventSubscription('test', event => {
            expectTypeOf(event).toEqualTypeOf<StoreEvent>()
            // @ts-expect-error Arbitrary event properties are not available.
            event.missing
        })
    }
}

describe('Store tracing visibility', () => {
    it('preserves the wrapper type when looking up a subscriber store instance', () => {
        expectTypeOf<ReturnType<StoreSubscriber<TraceStore>['getStoreInstance']>>()
            .toEqualTypeOf<TraceStore | undefined>()
    })

    it('keeps trace helpers protected without exposing a tracer', () => {
        const store = null as unknown as TraceStore
        // @ts-expect-error Tracers are not exposed by the core.
        store.tracer
        // @ts-expect-error Event publishing is protected and only available in subclasses.
        store.emit(store.store, 'debug:test')
        // @ts-expect-error Error reporting is protected and only available in subclasses.
        store.reportError(store.store, 'debug:test', new Error('failure'))
    })
})
