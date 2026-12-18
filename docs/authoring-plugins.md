# Plugin authoring guide

Build a Pinia plugin on top of `pinia-plugin-subscription` by providing one or
more subscribers to `createPlugin()`. A subscriber is invoked when Pinia
registers a store; it can extend the store, register subscriptions, and define
when it runs.

If you only want to **use** compatible plugins in an application, read
[Using compatible plugins](using-plugins.md) instead. Upgrading from 0.2.1?
See the [migration guide](migration-0.2.1-to-1.0.0.md).

## Choose an approach

| I want to… | Read… |
| --- | --- |
| Create a plain-object subscriber with a callback | [Create a subscriber with `createPluginSubscriber()`](create-plugin-subscriber.md) |
| Add helpers and state access around each Pinia store | [Use `EnhancedStoreSubscriber` and `EnhancedStore`](enhanced-store-subscriber.md) |
| Customize instance creation or subscriber lifecycle hooks | [`StoreSubscriber` advanced usage](enhanced-store-subscriber.md#access-the-wrapper-from-subscriber-hooks) |
| Control runtime environment and hydration timing | [Configure execution and hydration](subscriber-lifecycle.md) |
| Emit or consume store events and traces | [Events and tracing](events-and-tracing.md) |
| Test my plugin | [Testing plugins](testing-plugins.md) |

JavaScript examples are followed by TypeScript where useful. Types are optional
at runtime; they add editor support and compile-time checks.

## A simple callback subscriber

Use `createPluginSubscriber()` when the plugin does not need a class or an
`EnhancedStore` wrapper:

```js
import { createPluginSubscriber } from 'pinia-plugin-subscription/helpers'

export const myStoreSubscriber = createPluginSubscriber(
  'my-plugin',
  (context) => {
    if(context.options.myPluginOption) {
      // ...
      return true
    }

    return false
  }
)
```

The factory infers the callback context in TypeScript too, so no type
annotation is needed for this example. The factory guide covers typing a
subscriber object directly.

See [the factory guide](create-plugin-subscriber.md) for optional subscriber
properties and their types.

## A simple enhanced-store subscriber

Use `EnhancedStoreSubscriber` when a plugin benefits from a class wrapping
each Pinia store:

```js
import {
  EnhancedStore,
  EnhancedStoreSubscriber,
} from 'pinia-plugin-subscription/helpers'

class MyEnhancedStore extends EnhancedStore {
  protected static _requiredKeys = ['myPluginOption']

  init() {
    // use this.store, this.state, this.options, ...
  }
}

export const myStoreSubscriber = new EnhancedStoreSubscriber(
  'my-plugin',
  MyEnhancedStore
)
```

The TypeScript version can specify the wrapper type explicitly:

```ts
// ...

export const myStoreSubscriber =
  new EnhancedStoreSubscriber<MyEnhancedStore>('my-plugin', MyEnhancedStore)
```

`EnhancedStoreSubscriber` creates the wrapper only for stores that define
`storeOptions`. See [the class-based guide](enhanced-store-subscriber.md) for
the gating rules, wrapper API, and when to extend the lower-level
`StoreSubscriber` class instead.

## Register subscribers

The host application registers all subscribers through `createPlugin()`:

```js
import { createPlugin } from 'pinia-plugin-subscription'
import { myStoreSubscriber } from './plugins/my-plugin'

pinia.use(createPlugin([myStoreSubscriber]))
```

For runnable examples of plain-object, class-based, and SSR-aware plugins, see
the [demo reference implementation](../demo/README.md).
