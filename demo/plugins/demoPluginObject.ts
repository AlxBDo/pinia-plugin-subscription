import { createPluginSubscriber } from 'pinia-plugin-subscription/helpers'
import type { EventRegistry, PluginStoreOptions, StoreOnActionCallbackParameters } from 'pinia-plugin-subscription/types'


const pluginName = 'demo-plugin-object'

export function createDemoPluginObject() {
    const registries = new WeakMap<object, EventRegistry>()
    const emit = (store: { $id: string }, label: string, namespace: string) => {
        registries.get(store)?.emitter.emitEvent({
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
                        `demoPluginObject:onAction:${name}`,
                        `demo-plugin-object:on-action`
                    )
                    after(() => {
                        emit(
                            store,
                            `demoPluginObject:onAction:${name}:after`,
                            `demo-plugin-object:on-action:after`
                        )
                    })
                }
                return { callback, store }
            }
        }
    )
}