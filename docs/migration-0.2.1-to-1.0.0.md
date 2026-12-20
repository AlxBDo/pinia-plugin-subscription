# Migrating from 0.2.1 to 1.0.0

This is a historical guide. For the later event-registry tracing migration,
see the [devtools migration guide](../packages/devtools/docs/tracing.md#migrating-from-tracerhandler).

This guide covers application developers and authors of subscribers built
on `pinia-plugin-subscription`. It compares the `v0.2.1` release with the
1.0.0 API in this repository. Check the release notes and the compatibility
of each third-party subscriber before upgrading: a subscriber compiled
against 0.2.1 may need its own 1.0-compatible release.

The 1.0.0 API described here is based on the current development tree and
should be checked against the final release.

## Migration checklist

1. Upgrade `pinia-plugin-subscription` and compatible subscribers together.
2. Replace debug arguments and `createHydrationPlugin()` with
   `createPlugin(subscribers, options)`.
3. If you use reset or rollback, install and register
   `pinia-plugin-state-snapshots` and opt the relevant stores in.
4. If you use debug output, install `pinia-plugin-subscription-devtools` and
   configure a trace listener or the development panel.
5. Update imports, subscriber implementations, reset callbacks and enhanced
   store access as described below.
6. Test setup and options stores, reset callbacks, failing actions, SSR
   hydration, and any subscribers that share a store.

Pinia `^2.0.0 || ^3.0.0`, Vue `^3.0.0`, and Node.js `>=18` remain the
declared compatibility requirements.

## Registering plugins and controlling hydration

`createPlugin()` still accepts the subscriber array, but its second argument
is now an options object, not an array of names to debug.
`createHydrationPlugin()` has been removed; pass its execution and hydration
options directly to `createPlugin()` instead.

**0.2.1**

```js
import { nextTick } from 'vue'
import { createHydrationPlugin, PLUGIN_NAME } from 'pinia-plugin-subscription'

pinia.use(createHydrationPlugin([mySubscriber], {
  debug: [PLUGIN_NAME],
  runtimeEnvironment: 'client',
  hydrationScheduler: run => nextTick(run),
}))
```

**1.0.0**

```js
import { createPlugin } from 'pinia-plugin-subscription'

pinia.use(createPlugin([mySubscriber], {
  runtimeEnvironment: 'client',
}))
```

Configure subscriber execution and `hydrationScheduler` on the subscriber.
`subscriberExecution` and `runtimeEnvironment` remain available on
`createPlugin()`. Remove the old `debug` option or
`createPlugin(subscribers, [names])` argument and configure tracing
separately. Subscriber execution is now ordered by `execution.order`:
lower numbers run first, the default is `9`, and equal priorities retain
their declaration order. The snapshots subscriber uses order `0`.
Deferred execution still depends on the environment and scheduler, so do not
rely on array order alone to establish cross-subscriber dependencies.

For SSR, create the Pinia instance, plugin and any trace registry per
request. See [SSR / Nuxt](using-plugins.md#ssr--nuxt).

## Reset and rollback are separate and opt-in

In 0.2.1 the subscription plugin wrapped `$reset()` and installed
`$rollbackAfterFailure()` on registered stores. In 1.0.0 the core no longer
does either. Pinia's own options-store `$reset()` remains available; setup
stores need their own reset implementation or the snapshots plugin.

Install the separate package:

```bash
npm install pinia-plugin-state-snapshots
```

Register its subscriber alongside your existing subscribers:

```js
import { createPlugin } from 'pinia-plugin-subscription'
import { StateSnapshotsSubscriber } from 'pinia-plugin-state-snapshots'
import { mySubscriber } from './plugins/my-subscriber'

pinia.use(createPlugin([StateSnapshotsSubscriber, mySubscriber]))
```

Enable the features per store. The existing automatic rollback map keeps its
shape:

```js
import { ref } from 'vue'
import { defineAStore } from 'pinia-plugin-subscription'
import 'pinia-plugin-state-snapshots'

export const useCounterStore = defineAStore('counter', () => {
  const count = ref(0)

  function incrementThenFail() {
    count.value++
    throw new Error('Action failed')
  }

  return { count, incrementThenFail }
}, {
  overrideReset: true,
  rollbackAfterFailure: { incrementThenFail: ['count'] },
})
```

`overrideReset: true` enables the snapshots `$reset()` wrapper. To enable
manual rollback without automatic action snapshots, use
`rollbackAfterFailure: true`; an automatic rollback map also enables manual
rollback. Alternatively, set `StateSnapshotsSubscriber.overrideReset` or
`StateSnapshotsSubscriber.rollbackAfterFailure` to `true` before registration
to enable the corresponding feature globally.

The manual call still takes action arguments as **one array**, as in 0.2.1:

```js
await store.$rollbackAfterFailure(
  { action: 'save', stateKeys: ['count'] },
  ['argument'],
)
```

The method is installed only on stores enabled for the snapshots subscriber.
Its TypeScript property is optional; do not assume that a type augmentation
means the method exists at runtime. Import `RollbackActionParams` and
`RollbackAfterFailureParams` from `pinia-plugin-state-snapshots`, not from
the subscription package.

Snapshot cloning has supported-value and identity limitations. If capture
fails, the error is logged and the action still runs without that snapshot.
Restoration failures are reported differently for automatic and manual
rollback; see [snapshot support and limitations](../packages/state-snapshots/README.md#snapshot-support-and-limitations).

### Reset callbacks

The subscriber's `resetStoreCallback` is no longer collected by the core.
Replace it with `$onResetStore()` on stores whose snapshots reset wrapper is
enabled, or use the per-store `onReset` option:

```js
import { ref } from 'vue'
import { defineAStore } from 'pinia-plugin-subscription'
import 'pinia-plugin-state-snapshots'

const useCartStore = defineAStore('cart', () => {
  const items = ref([])
  return { items }
}, {
  overrideReset: true,
  onReset: store => console.log('Reset:', store?.$id),
})

const cart = useCartStore()
cart.$onResetStore?.(store => console.log('Reset callback:', store?.$id))
```

Unlike the old `resetStoreCallback`, both callbacks run **after** state
restoration. Move logic that depended on the pre-reset state accordingly.
`onReset` alone does not activate the snapshots subscriber: also enable
`overrideReset` or `rollbackAfterFailure`. If rollback is enabled, an
`onReset` option also enables the reset wrapper. `$onResetStore` is optional;
registered callbacks run only through the snapshots reset wrapper. Register
callbacks once per store, after the snapshots subscriber has run.

See the [state snapshots guide](../packages/state-snapshots/README.md) for
global configuration, callback behavior and error handling.

## Debugging and tracing

This section describes the 1.0.0 API. For the current event-based API,
including removal of `tracerHandler`, `trace()` and `traceError()`, follow the
[devtools migration guide](../packages/devtools/docs/tracing.md#migrating-from-tracerhandler).

0.2.1 selected debug output with plugin names. In 1.0.0 the core emits
structured trace events only when a `tracerHandler` is configured; it does not
provide the old debug console. Install the optional consumer:

```bash
npm install -D pinia-plugin-subscription-devtools
```

For example, select events by source and provide your own handler:

```js
import { createPlugin, PLUGIN_NAME } from 'pinia-plugin-subscription'
import { createTracerRegistry } from 'pinia-plugin-subscription-devtools'

const registry = createTracerRegistry({ redact: true })
registry.addListener({
  filter: [{ target: 'source', value: PLUGIN_NAME }],
  handler: event => console.log(event.label),
})

pinia.use(createPlugin([mySubscriber], {
  tracerHandler: registry.tracerHandler,
}))
```

Filters and namespaces are not a one-to-one replacement for the old debug
names. Tracing is disabled by default in production builds; errors can still
be reported through `console.error`. Payloads may contain sensitive data;
redaction is not enabled by default and does not redact error objects. See
the [tracing guide](../packages/devtools/docs/tracing.md) before logging
payloads, and use its development panel if preferred.

For subclass authors, replace `debugLog()` and `logError()` with protected
`trace()` and `traceError()`. Remove `debug` and custom-console constructor
arguments and the old `debug` / `console` accessors. See the
[tracing migration examples](../packages/devtools/docs/tracing.md#migrating-from-debuglog--logerror).

## Imports and type names

The root entry now exposes `createPlugin`, `defineAStore`,
`defineAStoreCtx`, `getEnhancedStore`, and `PLUGIN_NAME`. Move helper classes
and utilities to `pinia-plugin-subscription/helpers` and type-only imports to
`pinia-plugin-subscription/types`:

| 0.2.1 | 1.0.0 |
| --- | --- |
| `PluginSubscriber` from root or `helpers` | `StoreSubscriber` from `helpers` |
| `Store` from root or `helpers` | `EnhancedStore` from `helpers` |
| `PluginSubscription` from root | `PluginOrchestrator` from `helpers` |
| `PluginSubscriberInterface` from root or `types` | `StoreSubscriberInterface` from `types` |
| `PluginSubscriptionOptions` from root or `types` | `PluginOrchestratorOptions` from `types` |
| `PluginSubscriptionDefinition` from root | `PluginOrchestratorDefinition` from `types` |
| `isEmpty` from root or `helpers` | `isEmpty` from `helpers` |
| `CustomConsole` from root or `helpers` | Removed; use tracing or your own logging |
| `getDefineAStoreSetupContext`, `setEnhancedStore` from root | Same names from `helpers` |
| `getExtendingStore` from root | `getEnhancedStore` from root |
| `RollbackActionParams`, `RollbackAfterFailureParams` from root or `types` | Same names from `pinia-plugin-state-snapshots` |

Other still-supported types formerly imported from the root, such as
`StoreOptions` and `PluginExecutionOptions`, are available from the `types`
subpath. The old logging-specific types are not a direct replacement for
the new tracing types. Per-store option augmentation continues to use
`declare module 'pinia-plugin-subscription/types'` and
`StoreOptionsExtensions`.

## Migrating class-based subscribers

The base classes have been renamed and moved. A subscriber now supplies only
the instance factory to `super()` and declares a unique protected `_name`.
An `EnhancedStore` subclass uses `_name` instead of `_className`.

**0.2.1**

```ts
import { PluginSubscriber, Store } from 'pinia-plugin-subscription'

class MyStore extends Store {
  protected override _className = 'MyStore'
}

class MySubscriber extends PluginSubscriber<MyStore> {
  constructor() {
    super('my-plugin', MyStore.customizeStore.bind(MyStore))
  }
}
```

**1.0.0**

```ts
import { EnhancedStore, StoreSubscriber } from 'pinia-plugin-subscription/helpers'

class MyStore extends EnhancedStore {
  protected override _name = 'MyStore'
  protected static override _requiredKeysValidation: false = false
}

class MySubscriber extends StoreSubscriber<MyStore> {
  protected _name = 'my-plugin'

  constructor() {
    super(MyStore.customizeStore.bind(MyStore))
  }
}
```

`customizeStore()` requires `storeOptions`. Its default required-key check
requires a nonempty `_requiredKeys` list and truthy option values; the example
disables that check with `_requiredKeysValidation = false`. To gate your
subscriber on specific options, declare `_requiredKeys` instead. The factory
also performs initialization and registers disposal hooks; prefer it to a
factory that only calls the constructor.

Replace `this.storeInstance` in hooks with
`this.getStoreInstance(context.store)`. The lookup is keyed by the actual
store instance, so it remains correct for concurrent stores and after an
`await`. `hydrate(context)` and `afterHydration(context)` no longer receive
a debug boolean.

## Migrating plain-object subscribers and hooks

Rename the type and remove the old debug parameter. If an `invoke`
implementation uses its second argument, it is now an optional options
object with `createTracer` and `eventsRegistry`, **not** a boolean:

```ts
import type { StoreSubscriberInterface } from 'pinia-plugin-subscription/types'

export const mySubscriber: StoreSubscriberInterface = {
  name: 'my-plugin',
  invoke: (context, options) => {
    const tracer = options?.createTracer?.('my-plugin')
    tracer?.debug('Store registered', 'my-plugin:registered', {
      storeId: context.store.$id,
    })
    return true
  },
}
```

`storeOnActionSubscription` now receives the Pinia plugin context. A
zero-argument function can continue to ignore it, but code that needs the
current store can use `context.store`. `storeMutationSubscription` remains
a zero-argument factory. Multiple mutation callbacks for the same store are
now dispatched through one `$subscribe` hook; failures are reported without
blocking the other callbacks. Action callbacks also support asynchronous
results and report rejections.

For shared store events introduced during the 1.0 development cycle,
consumers receive an event object with a lazy `payload()` rather than
positional action arguments. Event subscriber errors are reported rather than
propagated; asynchronous consumers are not awaited. See
[store event registration](events-and-tracing.md#store-event-subscriptions)
for payloads and lifecycle details.

## Enhanced store setup contexts

`defineAStore()` and `defineAStoreCtx()` remain available. Replace
`getExtendingStore(ctx)` with `getEnhancedStore(ctx)` and write plugin
extensions to `ctx.extensions.enhancedStore` rather than the deprecated
`ctx.extensions.extending`. The old fallback is no longer read at runtime,
even though the deprecated property may still appear in the context type.
For plugin authors, `setEnhancedStore()` from `helpers` writes the supported
property.

Access the enhanced store lazily from an action: it is attached after the
setup function returns and subscribers run. See
[using plugin-added features](using-plugins.md#using-plugin-added-features-at-definition-time-defineastorectx).

## Further reading

- [Using compatible plugins](using-plugins.md)
- [Plugin authoring guide](authoring-plugins.md)
- [State snapshots](../packages/state-snapshots/README.md)
- [Tracing](../packages/devtools/docs/tracing.md)
- [Changelog](../CHANGELOG.md)
