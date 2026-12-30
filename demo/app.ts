import { createSSRApp } from 'vue'
import { createPinia, type StateTree } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { createTraceDevtools } from 'pinia-plugin-subscription-devtools'
import { StateSnapshotsSubscriber } from 'pinia-plugin-state-snapshots'
import { createResourceSubscriber } from 'pinia-plugin-repository-store'
import type { PluginRuntimeEnvironment, StoreSubscriberInterface } from 'pinia-plugin-subscription/types'
import { ExtendsPiniaStore } from 'pinia-plugin-extending-store'

import App from './App.vue'
import { eventsRegistryKey } from './injectionKeys'
import { createDemoPluginClass } from './plugins/DemoPluginClass'
import { createDemoPluginObject } from './plugins/demoPluginObject'

export function createDemoApp(
    runtimeEnvironment: PluginRuntimeEnvironment,
    initialState?: StateTree,
    extraSubscribers: StoreSubscriberInterface[] = []
) {
    const app = createSSRApp(App)
    const pinia = createPinia()

    if (initialState) {
        pinia.state.value = initialState
    }

    // Mounts the in-page panel in the browser; on the server only records the journal sent to the client
    const { registry: tracerRegistry } = createTraceDevtools()
    // Override store reset
    StateSnapshotsSubscriber.overrideReset = true
    const subscribers: StoreSubscriberInterface[] = [
        createDemoPluginClass(),
        createDemoPluginObject(),
        ExtendsPiniaStore,
        createResourceSubscriber({ environment: runtimeEnvironment }),
        StateSnapshotsSubscriber,
        ...extraSubscribers
    ]

    pinia.use(createPlugin(subscribers, {
        runtimeEnvironment,
        eventsRegistry: tracerRegistry.eventsRegistry
    }))

    app.use(pinia)
    app.provide(eventsRegistryKey, tracerRegistry.eventsRegistry)

    return {
        app, pinia,
        tracerRegistry
    }
}
