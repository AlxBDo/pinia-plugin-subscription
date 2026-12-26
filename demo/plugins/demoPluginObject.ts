import { createPluginSubscriber, getStoreInstanceId } from 'pinia-plugin-subscription/helpers'
import type { Store } from 'pinia'
import type {
    EventRegistry,
    PluginStoreOptions,
    StoreOnActionCallbackParameters
} from 'pinia-plugin-subscription/types'


const pluginName = 'demo-plugin-object'

export function createDemoPluginObject() {
    const registries = new WeakMap<object, EventRegistry>()
    const emit = (store: Store, label: string, namespace: string) => {
        registries.get(store)?.emitter.emitEvent({
            instanceId: getStoreInstanceId(store),
            name: `debug:${namespace}`,
            source: pluginName,
            scope: store.$id,
            payload: () => ({ label, namespace })
        })
    }

    return createPluginSubscriber(
        pluginName,
        (context, pluginOptions) => {
            const { options, store } = context
            if (pluginOptions?.eventsRegistry) {
                registries.set(store, pluginOptions.eventsRegistry)
                emit(store, 'demoPluginObject:initialized', 'demo-plugin-object:initialize')
            }

            return !!(options as PluginStoreOptions)?.storeOptions?.demo
        },
        {
            storeOnActionSubscription: ({ store }) => {
                const callback = ({ after, name }: StoreOnActionCallbackParameters) => {
                    emit(
                        store,
                        `demoPluginObject:debug:onaction:${name}`,
                        `demo-plugin-object:on-action`
                    )
                    after(() => {
                        emit(
                            store,
                            `demoPluginObject:debug:onaction:${name}:after`,
                            `demo-plugin-object:on-action:after`
                        )
                    })
                }
                return { callback, store }
            }
        }
    )
}