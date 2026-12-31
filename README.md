# pinia-plugin-subscription

Pinia plugin for Vue.js that helps building Pinia plugins by centralizing subscriber registration and providing an `EnhancedStore` base class for store helpers.

This project provides:
- a lightweight mechanism to declare "subscribers" that are invoked when stores are registered or updated by Pinia;
- an `EnhancedStore` base class (helper wrapper) to ease interacting with Pinia stores from subscribers or other plugin code;
- an API to create a Pinia plugin from a list of subscribers;
- optional `$reset` support and state rollback through the separate [`pinia-plugin-state-snapshots`](packages/state-snapshots/) package.

Deferred subscribers attach their action callbacks to their own store after
hydration; disposing a store removes its callbacks. Reset callbacks are managed
by the optional state-snapshots subscriber.
If a snapshot cannot be created, the state-snapshots subscriber logs the error
and lets the action run without that rollback snapshot.

## Installation

```bash
npm install pinia pinia-plugin-subscription
```

Register the plugin in your `main.ts`:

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

## Compatible Plugins

These plugins build on `pinia-plugin-subscription`; register their subscribers
with `createPlugin()` to use their features:

- **[pinia-plugin-subscription-devtools](packages/devtools/README.md):** structured tracing with filtered listeners, a per-store journal, payload redaction and an in-page panel.
- **[pinia-plugin-state-snapshots](packages/state-snapshots/README.md):** opt-in `$reset` wrapping and reset callbacks, plus state rollback when configured actions fail.
- **[pinia-plugin-repository-store](packages/resource/README.md):** repository-backed resources with collection criteria, configurable mappings and request lifecycle management.
- **[pinia-plugin-extending-store](https://github.com/AlxBDo/extending-pinia-store):** compose state, getters and actions from parent stores into a child store.
- **[pinia-plugin-persist-state](https://github.com/AlxBDo/pinia-plugin-persist-state):** persist store state to browser storage or IndexedDB, with optional encryption.
- **[pinia-plugin-action-flow](https://github.com/AlxBDo/pinia-plugin-action-flow):** define before/after flows around store actions, including validation and side effects.

Discover more compatible plugins on the [`pinia-plugin-subscription` GitHub topic](https://github.com/topics/pinia-plugin-subscription).

## Advanced Features

- **Diagnostic events:** the plugin and `EnhancedStore` emit events on the shared event registry. The optional `pinia-plugin-subscription-devtools` turns them into traces; see its [tracing documentation](packages/devtools/docs/tracing.md).
- **SSR and hydration control:** Configure whether each subscribed plugin runs on the server, the client, or only after client hydration.
- **Lifecycle safety:** `hydrate()` completes before `afterHydration()`; failed wrapper initialization is reported and cleaned up without delivering a partial instance, and disposal clears stale subscriber metadata.

Subscriber delivery and cleanup tracking are scoped per Pinia store instance,
even when stores from different Pinia instances share the same `$id`.
Store events are routed by event name and store instance; subscriptions without
an instance filter also receive matching emitted events from other instances.
Class-based subscribers can use `getStoreInstance(context.store)` in lifecycle
hooks to access the wrapper associated with that specific store.

For subscriber authors, store action events are emitted even without a `storeOnActionSubscription`.
The consumer receives an event; its `payload()` returns an object:
`ACTION_BEFORE` has `{ action, args, invocationKey, actionId, operation }`,
`ACTION_AFTER` has `{ action, result, invocationKey, actionId, operation }`,
and `ACTION_ON_ERROR` has `{ action, error, invocationKey, actionId, operation }`.
Devtools derive group identifiers from operation metadata. When present, the symbol identifies one
invocation; it may be `undefined` if the store has no event subscriber.
Event subscribers cannot interrupt the emitter: synchronous failures and async
rejections are reported with `console.error`, and other subscribers still run.
Async subscribers are not awaited.
Class-based subscribers define a unique `_name`; their `EnhancedStore` wrappers can
register event callbacks through protected helpers using the shared handler.
The orchestrator clears those subscriptions when the store is disposed. See
the [store events and tracing guide](docs/events-and-tracing.md#store-event-subscriptions).

An application can supply a shared event registry to observe events from the
first plugin invocation. Create a separate registry per application or SSR
request and unsubscribe observers when they are no longer needed:

```ts
import { createPlugin } from 'pinia-plugin-subscription'
import { createEventsRegistry } from 'pinia-plugin-subscription/helpers'

const eventsRegistry = createEventsRegistry()
const observer = eventsRegistry.createSubscriber('lifecycle')
observer.addSubscription('plugin:execution:start', event => {
  console.log(event.name, event.scope)
})
pinia.use(createPlugin(subscribers, { eventsRegistry }))
// Later: observer.unsubscribe()
```

Event payloads may contain sensitive application data; avoid logging them
without filtering and redaction.

For repeated emissions, bind a publisher to a source and store:

```ts
import { createEventPublisher } from 'pinia-plugin-subscription/helpers'

const publisher = createEventPublisher(eventsRegistry, { source: 'my-plugin', store })
publisher.emit('debug:my-plugin:ready', () => ({ ready: true }))
```

The publisher does not require devtools. Its payload factory is left unresolved
when no subscriber consumes it; a store-bound publisher routes to that instance.
Class-based plugins can use protected `emit(store, name, payload?)`
and `reportError(store, name, error, payload?)`; the store supplies the scope
and instance identity, and unhandled errors are logged.

## Documentation

The package serves two audiences:

| You want to… | Guide |
| --- | --- |
| Use a compatible plugin (e.g. `pinia-plugin-extending-store`, `pinia-plugin-persist-state`, `pinia-plugin-state-snapshots`) or built-in store features (`defineAStore`, `$reset`) | [Using compatible plugins](docs/using-plugins.md) |
| Build your own pinia plugin on top of `pinia-plugin-subscription` | [Plugin authoring guide](docs/authoring-plugins.md) |
| Upgrade from 0.2.1 to 1.0.0 | [Migration guide](docs/migration-0.2.1-to-1.0.0.md) |
| Debug stores and plugins with structured trace events | [Tracing](packages/devtools/docs/tracing.md) |

A runnable example lives in [`demo/`](demo/) (`npm run dev` for SPA mode or `npm run dev:ssr` for Vite SSR). The SSR example hydrates **one store from two environments**: a server-only subscriber loads request data (awaited before rendering and serializing Pinia state) and a client-only, deferred subscriber fills browser data after hydration, with a visual timeline; see the [demo reference implementation](demo/README.md). Plugins built on this package are discoverable through the [`pinia-plugin-subscription` GitHub topic](https://github.com/topics/pinia-plugin-subscription).

The demo also registers the resource subscriber and provides an in-memory lists
API for the local, git-ignored lists experiment. Its example selector switches
between rollback, enhanced-store, hydration and lists demonstrations. Data is
shared by clients until the demo server stops; see the [demo README](demo/README.md).

## Tested & maintained

The package is fully tested with [Vitest](https://vitest.dev/): runtime behavior, type-level contracts (`*.test-d.ts`) and performance regressions are covered, and coverage reports are available in `coverage/`. The full test suite and the build run on every push and pull request through [GitHub Actions](.github/workflows/ci.yml).

## Trust & supply chain

This package is **open source (MIT)** and developed in a [public repository](https://github.com/AlxBDo/pinia-plugin-subscription). You can read, audit, fork and self-host the code at any time — no vendor lock-in, no service-continuity risk.

Development follows these practices:

- **No direct pushes to `main`** — every change lands through a reviewed pull request (branch protection enforced).
- **Commits are GPG-signed** and verified on GitHub.
- **Tests and build gate every merge** — a pull request cannot merge with a failing CI run.
- **npm releases ship with provenance** — each published package is built and signed on GitHub Actions and cryptographically linked to the exact commit and CI run that built it ([example transparency log entry](https://search.sigstore.dev/?logIndex=2811656622)), so you can verify what you install.
- **Security issues are handled privately** — see [SECURITY.md](SECURITY.md) for the reporting process.

## License

MIT

## Publishing

The root package and the devtools and state-snapshots workspace packages are
published to npm via GitHub Actions on the same release. GitHub releases
marked as pre-releases use the `beta` dist-tag; stable releases use the
default `latest` tag. The workflow runs `scripts/publish-unpublished.mjs`,
which skips package versions already on npm, so it can be re-run after a
partial failure. It publishes through npm trusted publishing (GitHub OIDC, with provenance), so no `NPM_TOKEN` secret is needed: each package must declare this repository and the `npm-publish.yml` workflow (environment `publish`) as its trusted publisher on npmjs.com.
