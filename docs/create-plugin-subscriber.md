# `createPluginSubscriber()`

`createPluginSubscriber()` creates a plain-object subscriber without requiring
a class. It is a good fit when the plugin's behavior can be implemented in the
`invoke()` callback and optional lifecycle or subscription properties.

```ts
import { createPluginSubscriber } from 'pinia-plugin-subscription/helpers'

export const myStoreSubscriber = createPluginSubscriber(
  'my-plugin',
  (context, pluginOptions) => {
    console.log('store registered', context.store.$id)
    pluginOptions?.eventsRegistry?.emitter.emitEvent({
      name: 'debug:my-plugin:registered',
      scope: context.store.$id,
      source: 'my-plugin',
      payload: () => ({ label: 'Store registered', namespace: 'my-plugin:registered',
        data: { storeId: context.store.$id } })
    })
    return true
  }
)
```

`invoke()` receives the Pinia plugin context and optional plugin options.
Return `false` to skip this store; return `true` after successful setup.
`createPlugin()` supplies the plugin options, including the shared event registry.

## Signature and exports

```ts
createPluginSubscriber(
  name: string,
  invoke: StoreSubscriberInvoke,
  optionalProps?: Omit<StoreSubscriberInterface, 'name' | 'invoke'>
): StoreSubscriberInterface
```

Import the factory from `pinia-plugin-subscription/helpers`. Import public
types from `pinia-plugin-subscription/types`:

```ts
import type {
  StoreSubscriberInterface,
  StoreSubscriberInvoke,
} from 'pinia-plugin-subscription/types'
```

## Subscriber properties

`name` and `invoke` are required. The factory's `optionalProps` can contain
the following `StoreSubscriberInterface` members:

| Property | Type | Purpose |
| --- | --- | --- |
| `execution` | `PluginExecutionOptions` | Select runtime environment, hydration timing, and execution order. |
| `hydrationScheduler` | `PluginHydrationScheduler` | Schedule deferred client-side execution. |
| `hydrate` | `(context) => void \| Promise<void>` | Initialize plugin state during hydration. |
| `afterHydration` | `(context) => void \| Promise<void>` | Run after the subscriber's hydration hook. |
| `storeOnActionSubscription` | Store action subscription | Return a store and callback to subscribe to actions. |
| `storeMutationSubscription` | Store mutation subscription | Return a store and callback to subscribe to mutations. |
| `subscriptions` | `PluginSubscriptions` | Expose plugin-specific subscribers to other plugins. |
| `pluginOptions` | `EnhancedStoreOptions` | Options available to plugin-specific store helpers. |

For SSR behavior, hydration ordering, and execution defaults supplied to
`createPlugin()`, see [Execution and hydration](subscriber-lifecycle.md).
For event subscriptions and tracing, see [Events and tracing](events-and-tracing.md).

## Type the subscriber directly

When a factory is not needed, implement `StoreSubscriberInterface` directly.
The interface requires a `name` and `invoke()`; other properties are optional:

```ts
import type { StoreSubscriberInterface } from 'pinia-plugin-subscription/types'

export const myStoreSubscriber: StoreSubscriberInterface = {
  name: 'my-plugin',
  invoke: ({ store }) => {
    console.log('store registered', store.$id)
    return true
  },
}
```
