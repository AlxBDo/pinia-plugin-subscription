import { EnhancedStore, STORE_EVENTS } from 'pinia-plugin-subscription/helpers'

import type { StateTree, Store as PiniaStore, SubscriptionCallbackMutation } from "pinia"
import type {
    PluginStoreOptions,
    PluginOrchestratorOptions,
    StoreOnActionCallbackParameters
} from 'pinia-plugin-subscription/types'
import type { DemoPluginClassOptions } from '../types/plugin'


export default class DemoStore extends EnhancedStore {
    protected _name: string = 'DemoStore'
    protected static _requiredKeys?: string[] = ['active']
    private _storesAugmented: WeakSet<PiniaStore> = new WeakSet()

    constructor(store: PiniaStore, options: { storeOptions: DemoPluginClassOptions } & PluginStoreOptions) {
        super(store, options)
        this.initialize()
    }

    private augmentState() {
        this.addToState('pluginIsActive', true)
    }

    private augmentStore() {
        // Augment the store here if needed
        this.store.pluginIsActiveToggle = () => {
            this.state.pluginIsActive = !this.state.pluginIsActive
            this.emit(this._store, 'debug:demostore:pluginisactivetoggle', {
                pluginIsActive: this.state.pluginIsActive
            })
        }
    }

    protected static hasRequiredKeys(options: DemoPluginClassOptions & PluginStoreOptions & PluginOrchestratorOptions): boolean {
        // Plugin is executed only if the hasRequiredKeys check passes
        return options.active === true
    }

    private initialize() {
        if (this._storesAugmented.has(this.store as PiniaStore)) {
            return
        }
        // Using the trace method to log DemoStore methods execution
        // Store state, store and options are available using this.state, this.store and this.options
        this.emit(this._store, 'debug:demostore:initialize')

        this.augmentState()
        this.augmentStore()

        // Use this.onAction to handle store actions
        // Bind the onAction callback to the current instance
        this.onAction = this.onActionCallback.bind(this)

        // Use this.storeSubscribe to handle store mutations
        // Bind the onMutation callback to the current instance
        this.storeSubscribe = this.onMutationCallback.bind(this)

        this._storesAugmented.add(this.store as PiniaStore)

        this.addEventSubscription(STORE_EVENTS.ACTION_BEFORE, event => {
            const payload = typeof event.payload === 'function' ? event.payload() : event.payload
            console.log('--- TEST EVENTS ---', event, payload)
        })
    }

    private onActionCallback({ after, name, onError }: StoreOnActionCallbackParameters) {
        // Handle the mutation here
        this.emit(this._store, `debug:demostore:onaction:${name.toLowerCase()}`)

        after((result) => {
            this.emit(this._store, `debug:demostore:onaction:after:${name.toLowerCase()}`, () => ({ actionResult: result }))
        })

        onError((error) => {
            this.emit(this._store, `debug:demostore:onaction:error:${name.toLowerCase()}`, () => ({ actionError: error }))
        })
    }

    private onMutationCallback(_mutation: SubscriptionCallbackMutation<StateTree>) {
        // Handle the mutation here
        this.emit(this._store, 'debug:demostore:onmutation')
    }
}