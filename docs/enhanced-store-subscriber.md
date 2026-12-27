# `EnhancedStoreSubscriber` and `EnhancedStore`

Use `EnhancedStoreSubscriber` to create an `EnhancedStore` wrapper for each
eligible Pinia store. The wrapper provides state helpers, access to the
original store, and subscription and tracing methods.

## Basic implementation

```ts
import {
  EnhancedStore,
  EnhancedStoreSubscriber,
} from 'pinia-plugin-subscription/helpers'

class CartStore extends EnhancedStore {
  protected static override _requiredKeysValidation: false = false

  logStoreId(): void {
    console.log(this.store.$id)
  }
}

export const cartSubscriber =
  new EnhancedStoreSubscriber<CartStore>('cart-plugin', CartStore)
```

The subscriber constructor takes a unique name, an `EnhancedStore` subclass
or compatible instance factory, and optional execution settings:

```ts
new EnhancedStoreSubscriber<Instance>(
  name,
  createInstance,
  { executionOptions, hydrationScheduler }
)
```

Register it with [`createPlugin()`](authoring-plugins.md#register-subscribers).
The store must define `storeOptions` for the wrapper to be created. With the
default required-key validation, `_requiredKeys` must be nonempty and every
listed option must be truthy. Set `_requiredKeysValidation` to `'some'` to
accept any listed truthy option, or `false` to accept any store that defines
`storeOptions`. If no wrapper is created, the subscriber returns `false` and
the store is skipped.

## `EnhancedStore` API

`EnhancedStore` wraps a Pinia store and exposes these commonly used members:

| Member | Description |
| --- | --- |
| `store` | The original Pinia store. |
| `state` | The store state. |
| `options` | Options passed to the wrapper. |
| `addToState(name, value?)` | Add a property to the store state; setup-store properties are exposed as refs. |
| `getOption(optionName)` | Read a value from the store's `storeOptions`. |
| `getStatePropertyValue(propertyName)` | Read a state property, unwrapping refs. |
| `storeSubscribe` | Configure the factory for the store's `$subscribe` callback. |
| `onAction` | Configure the factory for the store's `$onAction` callback. |
| `addSubscription(pluginName, subscription, options?)` | Register a plugin-specific subscription. |
| `getSubscriptions()` | Return the registered subscriptions, if any. |
| `stateHas(property)` / `storeHas(property)` | Check for an own property on state or store. |
| `getValue(value)` | Unwrap a ref or return the value unchanged. |
| `isOptionApi()` | Check whether the store uses the options API. |

For event registration and trace methods, see [Events and tracing](events-and-tracing.md).

## Type per-store options

Add plugin-specific store options by augmenting `StoreOptionsExtensions`.
This package owns Pinia's `DefineStoreOptionsBase` augmentation; subscriber
plugins must not redeclare it, which can cause `TS2717` in consumer projects.

```ts
// my-subscriber-plugin/types.d.ts
declare module 'pinia-plugin-subscription/types' {
  interface StoreOptionsExtensions {
    cartPluginEnabled?: boolean
  }
}
```

Declare optional keys with plugin-specific names to avoid collisions. At
runtime, the merged values are available through
`context.options.storeOptions` and the wrapper's `getOption()`.

## Access the wrapper from subscriber hooks

`EnhancedStoreSubscriber` is designed for the common class-based case. Extend
`StoreSubscriber` directly when you need custom instance creation or more
control over subscriber behavior:

```ts
import {
  EnhancedStore,
  StoreSubscriber,
} from 'pinia-plugin-subscription/helpers'

class CartStore extends EnhancedStore {
  protected static override _requiredKeysValidation: false = false
}

class CartSubscriber extends StoreSubscriber<CartStore> {
  protected _name = 'cart-plugin'

  constructor() {
    super(CartStore)
  }
}
```

`StoreSubscriber<Instance>` types `getStoreInstance(store)` and lifecycle
hooks for the selected `EnhancedStore` subclass. Its hooks include
`hydrate()`, `afterHydration()`, and the optional `pluginCreated` callback.
Each concrete subscriber must define a unique protected `_name`, used for
subscriber identity, execution options, and tracing. `execution` and
`hydrationScheduler` can be set on the subscriber.
Use the store passed to each hook to retrieve its wrapper, including after an
`await`; wrappers are keyed by store identity, not `$id`. Store disposal does
not cancel an already-running hydration hook.

The built-in `EnhancedStore.customizeStore()` factory performs both wrapper
initialization and disposal setup. If you provide a custom factory, ensure it
preserves the required setup rather than only calling the constructor.

If `init()` fails, the built-in factory reports the error, runs the
instance's registered `onDispose()` callbacks, and returns `undefined`.
The subscriber is not delivered, and other subscribers can still run.
Register cleanup before acquiring resources that might need releasing if
initialization fails. The factory cannot undo side effects for which no
cleanup was registered; each wrapper owns that cleanup.

For execution settings and SSR lifecycle guidance, see
[Execution and hydration](subscriber-lifecycle.md).
