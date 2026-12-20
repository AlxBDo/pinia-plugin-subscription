import { EnhancedStore } from 'pinia-plugin-subscription/helpers'

import type { StateTree, Store as PiniaStore, SubscriptionCallbackMutation } from 'pinia'
import type { EnhancedStoreOptions } from 'pinia-plugin-subscription/types'
import type {
    HydrationEnvironment,
    VisitorBrowserData,
    VisitorServerData,
    VisitorState
} from '../types/plugin'

// Diagnostics are published to the shared event registry.
export default class VisitorEnvironmentStore extends EnhancedStore {
    protected _name: string = 'VisitorEnvironmentStore'

    constructor(store: PiniaStore, options: EnhancedStoreOptions) {
        super(store, options)
        this.storeSubscribe = this.onMutationCallback.bind(this)
    }

    protected static hasRequiredKeys(options: { demoEnvironmentHydration?: unknown }): boolean {
        return options.demoEnvironmentHydration === true
    }

    async hydrateFromServer(loadData: () => Promise<VisitorServerData>): Promise<void> {
        this.emit(this._store, 'debug:visitorenvironmentstore:server:hydrate:start')
        try {
            const data = await loadData()

            this.patchVisitor('server', 'Subscriber loaded the request data, before rendering', (state) => {
                state.server = data
            })
            this.emit(this._store, 'debug:visitorenvironmentstore:server:hydrate:done', () => ({ ...data }))
        } catch (error) {
            this.reportError(this._store, 'debug:visitorenvironmentstore:server:hydrate', error)
            throw error
        }
    }

    hydrateFromBrowser(readBrowserData: () => VisitorBrowserData): void {
        this.emit(this._store, 'debug:visitorenvironmentstore:browser:hydrate:start')
        try {
            const data = readBrowserData()

            this.patchVisitor('client', 'Subscriber read the browser APIs, after hydration', (state) => {
                state.browser = data
            })
            this.emit(this._store, 'debug:visitorenvironmentstore:browser:hydrate:done', () => ({ ...data }))
        } catch (error) {
            this.reportError(this._store, 'debug:visitorenvironmentstore:browser:hydrate', error)
            throw error
        }
    }

    private onMutationCallback(_mutation: SubscriptionCallbackMutation<StateTree>) {
        this.emit(this._store, 'debug:visitorenvironmentstore:onmutation')
    }

    private patchVisitor(
        environment: HydrationEnvironment,
        label: string,
        update: (state: VisitorState) => void
    ) {
        this.store.$patch((state: StateTree) => {
            const visitor = state as VisitorState

            update(visitor)
            visitor.steps.push({ at: new Date().toISOString(), environment, label })
        })
    }
}
