# pinia-plugin-state-snapshots

`pinia-plugin-state-snapshots` gives Pinia stores a reset capability and adds
state rollback for actions. In particular, it can provide `$reset` for setup
stores, where Pinia does not supply the Options API's built-in reset method.
The plugin restores a deep clone of the store's initial state, so each reset
starts from the original values rather than reusing mutable references. It can
also restore state when an action fails, helping stores remain consistent
without adding snapshot logic to each action.

For applications upgrading `pinia-plugin-subscription` from 0.2.1, see the
[migration guide](https://github.com/AlxBDo/pinia-plugin-subscription/blob/main/docs/migration-0.2.1-to-1.0.0.md). Reset and rollback
are no longer installed by the subscription package itself.

## Installation

Install Pinia, Vue, the subscription package, and this plugin:

```bash
npm install pinia vue pinia-plugin-subscription pinia-plugin-state-snapshots
```

## Usage

Register `StateSnapshotsSubscriber` with Pinia through
`pinia-plugin-subscription`, then define a store with `defineAStore`.

```ts
import { createApp, ref } from 'vue'
import { createPinia } from 'pinia'
import { createPlugin, defineAStore } from 'pinia-plugin-subscription'
import { StateSnapshotsSubscriber } from 'pinia-plugin-state-snapshots'
import App from './App.vue'

const pinia = createPinia()
pinia.use(createPlugin([StateSnapshotsSubscriber]))

export const useCounterStore = defineAStore(
  'counter',
  () => {
    const count = ref(0)

    function incrementThenFail() {
      count.value++
      throw new Error('Action failed')
    }

    return { count, incrementThenFail }
  },
  {
    overrideReset: true,
    rollbackAfterFailure: {
      incrementThenFail: ['count'],
    },
  },
)

const app = createApp(App)
app.use(pinia)
app.mount('#app')
```

## Documentation

This plugin uses [`pinia-plugin-subscription`](https://github.com/AlxBDo/pinia-plugin-subscription)
to register its subscriber with Pinia.

### Subscriber execution order

`StateSnapshotsSubscriber` defaults to execution order `0`, before the
subscription package's default order `9`. This makes `$onResetStore` available
to later subscribers when reset wrapping is enabled, and registers automatic
rollback event handlers early so they can capture state before later event
handlers modify it. Subscribers with a lower order, equal-order subscribers
registered first, and event observers registered earlier can still run first.
The order can be overridden through the subscription package's execution options.

### Reset behavior

The subscriber creates a per-store instance when `overrideReset` or
`rollbackAfterFailure` is enabled, either globally on the subscriber or in the
store options. For such a store, it installs a `$reset` wrapper when
`overrideReset` is enabled or the store's `onReset` option is a function.
The subscriber exposes `$onResetStore` during its initialization and captures
the initial state once, at the end of the orchestrator's synchronous execution.
This includes synchronous state additions by later subscribers. Each subsequent
call to `$reset()` patches the store with a fresh deep clone of that state.
Before capture, the existing `$reset` remains in effect and these callbacks do
not run. If capture fails, the error is logged, the existing `$reset` remains
unchanged, and the newly installed `$onResetStore` is removed.

The end event does not wait for deferred subscribers, asynchronous hydration,
other Pinia plugins, or later state changes. Their changes are not guaranteed
to be included in the reset state. Do not defer `StateSnapshotsSubscriber`
itself: it must be initialized before the end event to capture the reset state.

Reset options:

| Option | Scope | Description |
| --- | --- | --- |
| `overrideReset` | `StateSnapshotsSubscriber` | Set to `true` to enable reset wrapping for every store registered with this subscriber. |
| `overrideReset` | Store options | Set to `true` to enable reset wrapping for one store. |
| `onReset` | Store options | Callback invoked before a wrapped reset restores the state. If the subscriber is enabled for the store through `rollbackAfterFailure`, it also enables reset wrapping. |

Reset wrapping is opt-in. `onReset` alone does not activate the subscriber:
at least one `overrideReset` or `rollbackAfterFailure` setting must also be
enabled. If `rollbackAfterFailure` is enabled without `overrideReset` or an
`onReset` callback, the existing `$reset` is left unchanged.

#### Reset callback examples

When reset wrapping is enabled, stores expose `$onResetStore(callback)`.
Register callbacks after obtaining the store. They run before `$reset()`
patches the store and receive the current store and a deeply readonly clone
of the state captured during initialization. Each callback receives its own
clone, so mutations at runtime cannot change the reset or another callback's
snapshot. The readonly type is a TypeScript constraint, not runtime freezing.
Mutable built-ins such as `Date` can still expose mutating methods even through
Vue's `DeepReadonly`; isolation prevents those mutations from affecting reset.

```ts
import { onUnmounted, ref } from 'vue'

export const useCounterStore = defineAStore(
  'counter',
  () => {
    const count = ref(0)
    return { count }
  },
  {
    overrideReset: true,
  },
)

// In a component setup:
const counterStore = useCounterStore()
const unsubscribe = counterStore.$onResetStore?.((store, initialState) => {
  console.log('Resetting', store.count, 'to', initialState.count)
})
onUnmounted(() => unsubscribe?.())
```

Alternatively, provide an `onReset` callback in the store options. For example,
this enables reset wrapping alongside manual rollback without `overrideReset`:

```ts
const useCounterStore = defineAStore('counter', () => {
  const count = ref(0)
  return { count }
}, {
  rollbackAfterFailure: true,
  onReset: (store, initialState) => console.log('Resetting', store, initialState),
})
```

Both `onReset` and callbacks registered with `$onResetStore()` run before state
restoration. Each registration returns an idempotent unsubscribe function;
remove component subscriptions on unmount. Registrations are per store and the
same callback may be registered more than once. None of these callbacks run
through this plugin unless its `$reset` wrapper was installed.

Asynchronous callbacks are not awaited by `$reset()`, which remains synchronous.
Thrown errors and rejected promises are logged; callers cannot await or catch
callback failures through `$reset()`. Use an explicit asynchronous action when
the caller must wait for a remote operation. Capture values from the current
store before the first `await` if the callback needs the pre-reset state.

### Automatic action rollback

Set `rollbackAfterFailure` in the store options to configure automatic
snapshots. Its keys are action names; each value is either `'all'` to capture
the full state or an array of state keys to capture. An empty key array also
selects the full state. Only the selected keys are restored on failure.

Set `rollbackAfterFailure: true` to enable manual rollback without configuring
automatic snapshots. Alternatively, set `StateSnapshotsSubscriber.rollbackAfterFailure`
to `true` to enable manual rollback for all stores; per-store action maps
still control automatic rollback.

The plugin captures a separate snapshot at the start of each action invocation.
If that invocation succeeds, its snapshot is discarded; if it fails, its
snapshot is restored and the action's original error is propagated. Nested and
overlapping calls are tracked independently. A rollback restores the state as
it was when that invocation began; it does not merge changes made by other
actions while it was pending.
Automatic rollback only observes actions after the orchestrator installs its
action hook; actions invoked during subscriber initialization are not covered.

### Manual rollback

Stores with `overrideReset` or `rollbackAfterFailure` enabled also receive
`$rollbackAfterFailure({ action, stateKeys }, args?)`. `action` is the action
name; `stateKeys` uses the same `'all'` or key-array selection as automatic
rollback and defaults to the full state. Supply action arguments as a single
array in `args`. Manual rollback can invoke an action even if it has no
automatic rollback configuration. An invalid action name throws a `TypeError`.
The method resolves to `undefined` when the action succeeds and propagates the
action error if it fails.

### Snapshot support and limitations

Snapshots support primitives (except symbols), plain and null-prototype
objects, arrays, `Map`, `Set`, `Date`, and `URL`. Cycles and shared references
are preserved, and Vue proxies and refs are captured as values. Functions,
symbols, unsupported class instances and built-ins, accessors, non-enumerable
properties, symbol keys, and self-referential refs are not supported.

If snapshot creation fails (for example, because state contains an unsupported
value or a requested key is invalid), the plugin logs the error and still runs
the action without that rollback snapshot. The action's result or error is not
replaced by the snapshot-capture failure. For automatic rollback, a restoration
failure is logged as an `AggregateError` containing both errors, while the
original action error is propagated. For manual rollback, the `AggregateError`
is propagated to the caller. Restoration may have partially changed state.
Restoring replaces selected
top-level values, so references held outside the store may continue pointing
to the old objects. If neither option is enabled, the subscriber does not
create a `StateSnapshots` wrapper and installs neither rollback nor reset
callbacks. The Pinia type augmentation is global, so the presence of
`$rollbackAfterFailure` in TypeScript does not guarantee installation at runtime.

## Tests

The package is tested with [Vitest](https://vitest.dev/) as part of the parent
repository's test suite and continuous-integration workflow.
Run `npx vitest run packages/state-snapshots/src/tests` from the repository root
to run this package's runtime and type-level tests.

## Publishing

Releases are published to npm through the repository's
[GitHub Actions release workflow](https://github.com/AlxBDo/pinia-plugin-subscription/blob/main/.github/workflows/npm-publish.yml).
GitHub pre-releases use the npm `beta` tag; stable releases use `latest`.
Publishing uses npm provenance.

## License

[MIT](../../LICENSE)
