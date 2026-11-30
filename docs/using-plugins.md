# Using compatible plugins

Guide for **application developers** who consume plugins built on
`pinia-plugin-subscription` (for example `pinia-plugin-extending-store` or
`pinia-plugin-persist-state`), or who use this package's built-in store
features directly.

If you want to **build your own pinia plugin** on top of this package, read
the [plugin authoring guide](authoring-plugins.md) instead.

Upgrading from 0.2.1? See the [migration guide](migration-0.2.1-to-1.0.0.md).

> **Documentation convention:** JavaScript examples come first and are
> complete and runnable as-is. TypeScript versions follow, adding type
> annotations and generics. Types are always optional at runtime — they only
> add autocompletion and compile-time checks.

## What compatible plugins can use

Plugins built on `pinia-plugin-subscription` use the shared subscriber
registration and execution infrastructure:

- **Single registration point** — all subscribers are registered through one
  `createPlugin()` call.
- **Configurable execution** — subscribers can declare their runtime
  environment (`client`, `server` or `both`) and whether they run immediately
  or after client hydration.
- **Optional tracing** — the core emits structured events when a
  `tracerHandler` is configured; a compatible tracing plugin can consume them.
- **Optional reset and rollback** — `pinia-plugin-state-snapshots` can add
  `$reset` to setup-style stores and restore configured state when an action
  fails. Reset wrapping is opt-in; it is not provided automatically to every
  store or by every compatible plugin.

## Installation

```bash
npm install pinia pinia-plugin-subscription
```

## Registering compatible plugins

Compatible plugins expose **subscribers** that are passed to
`createPlugin()`.

### JavaScript

```js
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { myStoreSubscriber } from './plugins/my-store'
import App from './App.vue'

const app = createApp(App)
const pinia = createPinia()

pinia.use(createPlugin([myStoreSubscriber]))

app.use(pinia)
app.mount('#app')
```

### TypeScript

The TypeScript version is identical — `createPlugin()` is fully typed and
requires no generics:

```ts
import { createPlugin } from 'pinia-plugin-subscription'
import type { StoreSubscriberInterface } from 'pinia-plugin-subscription/types'

const subscribers: StoreSubscriberInterface[] = [myStoreSubscriber]

pinia.use(createPlugin(subscribers))
```

## Defining stores: `defineAStore`

`defineAStore()` is a drop-in replacement for pinia's `defineStore()` that
wires the store to receive plugin options while preserving the full
TypeScript typing of the store and its state.

### Signature

```ts
defineAStore(id, storeDefinition, options?)
defineAStore<Sto, Sta>(id, storeDefinition, options?) // explicit typings
```

| Parameter | Type | Description |
| --- | --- | --- |
| `id` | `string` | Unique store identifier — same as pinia's `defineStore()`. |
| `storeDefinition` | options object \| setup function | Same shape as pinia's `defineStore()`: an options object (`state`, `getters`, `actions`) or a setup function returning state and actions. |
| `options` | `StoreOptions` (optional) | Per-store options contributed by installed plugins through `StoreOptionsExtensions`. |

### Type parameters (TypeScript only)

The type parameters are **optional**. When they are omitted, the state,
getters and actions are inferred from the store definition (the setup
function return or the options object), exactly like pinia's `defineStore()`
— IDEs list the store members and display action prototypes at every call
site.

| Generic | Role |
| --- | --- |
| `Sto` | Interface describing the store's exposed behavior (actions and getters). |
| `Sta` | Interface describing the store's state. |

Provide `Sto` and `Sta` explicitly when plugins augment the store with
members not returned by the setup function: the returned definition is then
typed as `DefineAStoreDefinition<Sto, Sta>`, whose call signature exposes
`Sto` and `Sta` on the store. `DefineAStoreDefinition` extends pinia's
`StoreDefinition`, so the returned `useStore` stays assignable wherever a
standard store definition is expected.

### JavaScript example

No generics, no annotations — the function behaves like `defineStore()`
plus plugin options (in TypeScript, the store members are inferred from the
returned object):

```js
import { ref } from 'vue'
import { defineAStore } from 'pinia-plugin-subscription'
import 'pinia-plugin-state-snapshots'

export const useCounterStore = defineAStore('counter', () => {
  const count = ref(0)

  function increment() {
    count.value++
  }

  return { count, increment }
}, {
  rollbackAfterFailure: { increment: ['count'] }
})
```

### TypeScript example (setup style)

```ts
import { ref } from 'vue'
import { defineAStore } from 'pinia-plugin-subscription'

export interface CounterState {
  count: number
}

export interface CounterStore {
  increment: () => void
}

export const useCounterStore = defineAStore<CounterStore, CounterState>(
  'counter',
  () => {
    const count = ref(0)

    function increment() {
      count.value++
    }

    return { count, increment }
  }
)

// Consumption is fully typed:
// const store = useCounterStore()
// store.count       → number
// store.increment() → void
```

### TypeScript example (options style)

```ts
import { defineAStore } from 'pinia-plugin-subscription'

export interface ResourceId {
  '@id'?: string
  id?: string
}

export const useResourceIdStore = defineAStore('resourceId', {
  state: (): ResourceId => ({
    '@id': undefined,
    id: undefined
  }),

  actions: {
    setData(data: Partial<ResourceId>) {
      if (data['@id']) { this['@id'] = data['@id'] }
      if (data.id) { this.id = data.id }
    }
  }
})
```

## Using plugin-added features at definition time: `defineAStoreCtx`

When a plugin adds state or actions to your stores (an "enhanced store"),
`defineAStoreCtx()` lets your setup function use those additions while the
store is being defined.

### Signature

```ts
defineAStoreCtx(id, setup, options?)
defineAStoreCtx<Sto, Sta, TExtraExtensions>(id, setup, options?) // explicit typings
```

| Generic | Role |
| --- | --- |
| `Sto` | Store behavior interface (as in `defineAStore`, optional — inferred when omitted). |
| `Sta` | Store state interface (as in `defineAStore`, optional — inferred when omitted). |
| `TExtraExtensions` | Extra extension keys available on `ctx.extensions` (optional). |

The setup function receives a `ctx` object with `{ id, extensions }`. Use
`getEnhancedStore<T>()` to retrieve the plugin-added store API:

```ts
import { defineAStoreCtx, getEnhancedStore } from 'pinia-plugin-subscription'

type EnhancedStore = { addItem: (value: unknown) => void }

export const useMyStore = defineAStoreCtx('myStore', (ctx) => {
  return {
    addViaEnhanced: (value: unknown) => getEnhancedStore<EnhancedStore>(ctx).addItem(value)
  }
})
```

Without explicit generics, the enhanced-store properties are `unknown`, since
the type added by a plugin cannot be inferred from this store's setup return.
Pass the enhanced-store type through `<Sto, Sta>` (with the behavior and state
interfaces) when it is known, or use `getEnhancedStore<YourEnhancedStore>(ctx)`.
Provide `TExtraExtensions` as a third generic when adding custom extension keys.

`defineAStoreCtx()` enables the `enhancedStore` store option automatically.
The internal setup-context lookup is cleaned up as soon as the store is
associated (and on store dispose), which limits map growth over time.

> The enhanced store is attached once plugins have run, after the setup
> function returns: call getEnhancedStore() lazily (inside actions), not
> during setup. See [`demo/stores/enhanced-store.ts`](../demo/stores/enhanced-store.ts).

## `$reset` on registered stores

Register `StateSnapshotsSubscriber` and enable its `overrideReset` option to
add `$reset()` to a store. The wrapper restores a fresh copy of the initial
state captured at registration, including for setup-style stores. Enable it
globally on the subscriber or per store (see the
[state-snapshots documentation](../packages/state-snapshots/README.md)):

```js
const store = useCounterStore()
store.increment()
store.$reset() // state is back to its initial value
```

When the wrapper is installed, callbacks registered with `$onResetStore()`
run after the state is restored. A store option `onReset` also runs after
restoration. When `rollbackAfterFailure` enables the subscriber for a store,
an `onReset` callback enables the reset wrapper even without `overrideReset`.
`onReset` alone does not activate the subscriber.

## State rollback on action failure

Install `pinia-plugin-state-snapshots` and register `StateSnapshotsSubscriber`
with `createPlugin` (see its [README](../packages/state-snapshots/README.md)).
The subscriber can automatically restore the previous state when an action
throws. Declare the state keys to snapshot per action via the
`rollbackAfterFailure` store option:

```js
import { ref } from 'vue'
import { defineAStore } from 'pinia-plugin-subscription'
import 'pinia-plugin-state-snapshots'

export const useMyStore = defineAStore('myStore', () => {
  const count = ref(0)

  function riskyAction() {
    count.value += 1
    throw new Error('Something went wrong')
  }

  return { count, riskyAction }
}, {
  rollbackAfterFailure: {
    // only the listed keys are snapshotted / restored (deep-cloned)
    riskyAction: ['count']
  }
})
```

Before a configured action runs, the declared state keys are snapshotted.
If the action throws (synchronously or by rejecting its returned promise),
the snapshot is restored through a `$patch` mutation. The snapshot is always
discarded once the action completes or fails. Supported values, error handling,
and identity limitations are documented in the package README.
If snapshot creation fails, the error is logged and the action still runs
without that rollback snapshot. If automatic restoration fails, the failure
and original action error are logged together, and the original action error
is propagated; the state may be partially restored.

Only the actions listed in `rollbackAfterFailure` are snapshotted, so
unrelated actions pay no cloning cost. Use `'all'` or `[]` instead of a key list to
snapshot the full state — prefer explicit keys for large states.

Action names starting with `_` or `$` are rejected to protect internal store
methods.

### Manual rollback with `$rollbackAfterFailure`

Stores with `overrideReset` or `rollbackAfterFailure` enabled expose a
`$rollbackAfterFailure` method to run an action with an explicit snapshot.
Use `rollbackAfterFailure: true` to enable manual rollback without configuring
automatic snapshots. The global type augmentation does not guarantee that the
method is installed on stores without these options:

```js
const store = useMyStore()

try {
  await store.$rollbackAfterFailure(
    { action: 'riskyAction', stateKeys: ['count'] },
    ['firstArgument', 'secondArgument'] // action arguments, as a single array
  )
} catch (error) {
  // the action failed and the state was restored
}
```

- `params.action` — the name of the action to execute.
- `params.stateKeys` — optional; the state keys to snapshot, or `'all'`
  (default when omitted or empty). An empty array also means the full state
  for automatic rollback configured in store options.
- `args` — optional; the action arguments, provided as a single array
  (forwarded to the action via `apply()`).
- The original error is rethrown after the state is restored; if restoring fails,
  an `AggregateError` contains both errors.

## Tracing

Tracing is provided by the separate `pinia-plugin-subscription-devtools`
package (`npm install -D pinia-plugin-subscription-devtools`); the plugin
emits nothing without it. See its
[Tracing documentation](../packages/devtools/docs/tracing.md) for the full
guide. Tracing is disabled by default in production builds and can mask
sensitive payload keys with `createTracerRegistry({ redact: true })`.

Register listeners independently from plugin construction:

```js
import {
  createTracerRegistry
} from 'pinia-plugin-subscription-devtools'
import {
  createPlugin
} from 'pinia-plugin-subscription'

const traceGroupsRegistry = createTracerRegistry()

traceGroupsRegistry.addListener({
  filter: [{ target: 'scope', value: 'cart' }],
  handler: event => myLogger.debug(event)
})

pinia.use(createPlugin([myStoreSubscriber], {
  tracerHandler: traceGroupsRegistry.tracerHandler
}))
```

Criteria can target a source, namespace, store scope, or trace level and
support the `equals`, `contains`, `startsWith` and `endsWith` comparators.
Criteria use `every` by default; pass `{ filterMode: 'some' }` to match any
criterion. The `handler` receives every matching event; nothing is printed
to the console by the package.

```js
traceGroupsRegistry.addListener({
  filter: [
    { target: 'scope', value: 'cart' },
    { target: 'namespace', comparator: 'startsWith', value: 'pluginorchestrator:subscription:' }
  ],
  handler: event => myLogger.debug(event)
}, { filterMode: 'every' })
```

## SSR / Nuxt

The package is SSR-safe by design. Each compatible plugin declares its own
execution policy, so nothing browser-only runs on the server unless the
plugin explicitly allows it.

For request isolation, create the app, Pinia instance, trace registry, and
plugin inside the per-request app factory. Do not store the registry or the
`createPlugin()` result at module scope: both retain request-associated
listeners or plugin state. A new registry per request also avoids races
between concurrent requests; do not clear a shared registry when one request
finishes.

```js
import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { createTracerRegistry } from 'pinia-plugin-subscription-devtools'
import App from './App.vue'
import { subscribers } from './subscribers'

export function createRequestApp(traceCriteria) {
  const app = createSSRApp(App)
  const pinia = createPinia()
  const traceGroupsRegistry = createTracerRegistry()

  traceGroupsRegistry.addListener({ filter: traceCriteria, handler: logTrace })
  pinia.use(createPlugin(subscribers, {
    tracerHandler: traceGroupsRegistry.tracerHandler
  }))
  app.use(pinia)

  return { app, pinia }
}
```

Call `createRequestApp()` once for each incoming SSR request. The request's
trace criteria are then registered only in that request's registry and plugin.

When a plugin needs a runtime-specific scheduler or environment override —
without forcing every app to re-declare the plugin's execution policy —
register it through the dedicated hydration helper:

```js
import { nextTick } from 'vue'
import { createPlugin } from 'pinia-plugin-subscription'

pinia.use(createPlugin([persistedStateSubscriber], {
  hydrationScheduler: (run) => {
    nextTick(() => run())
  }
}))
```

`createPlugin(subscribers, options?)` accepts
`PluginOrchestratorOptions`:

| Option | Type | Description |
| --- | --- | --- |
| `execution` | `PluginExecutionOptions` | Global execution policy override. |
| `hydrationScheduler` | `(run: () => void) => void` | Scheduler used for deferred hydration. |
| `runtimeEnvironment` | `'client' \| 'server'` | Forces the runtime environment. |
| `subscriberExecution` | `Record<string, PluginExecutionOptions>` | Per-subscriber execution overrides, keyed by subscriber name. |

If you are authoring a plugin and need to declare its SSR policy, see the
[execution policy & SSR section](authoring-plugins.md#execution-policy--ssr)
of the authoring guide.

## Ecosystem

Plugins built on `pinia-plugin-subscription`:

- `pinia-plugin-extending-store`
- `pinia-plugin-persist-state`

Check each plugin's own README for its specific store options and behavior.

Browse all compatible plugins through the [`pinia-plugin-subscription` GitHub topic](https://github.com/topics/pinia-plugin-subscription), and add the topic to your own plugin's repository (and `pinia-plugin-subscription` to its `keywords`) so users can find it. A runnable example is available in [`demo/`](../demo/README.md).
