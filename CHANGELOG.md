# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Publish to npm through trusted publishing (OIDC) instead of a long-lived `NPM_TOKEN`.

### Added
- Publish request outcome events from `pinia-plugin-resource`; the demo lists experiment now writes through store actions and listens to these events.
- Add a server-side, in-memory lists API to the demo and register the resource subscriber for the local lists experiment.
- Add the `pinia-plugin-resource` workspace for repository-backed resources and collections.
- Provide `createEventPublisher` to emit events for a source and optional store without a devtools dependency.
- Allow applications to supply a shared events registry and register unscoped event observers before plugin execution.

### Changed
- Refresh the demo's example selector and lists presentation, and explain the enhanced-store example.
- **Breaking:** the core no longer accepts `tracerHandler` or supplies `createTracer`; diagnostics use the shared event registry. Replace protected `trace` / `traceError` with `emit(store, name, payload?)` / `reportError(store, name, error, payload?)`. See the devtools tracing migration guide.
- **Breaking:** action events carry `actionId` and structured `operation` metadata instead of `groupId`. Trace group formatting and `traceGroups` move to devtools.
- **Breaking:** rename `deferredTraceGroupTimeout` to `deferredOperationTimeout`; its default and timeout behavior are unchanged.
- Nested subscriptions receive the same event registry as their parent.

### Fixed
- Do not deliver a partially initialized `EnhancedStore`; report initialization failures and run only that instance's registered disposal callbacks.
- Type class-based event subscription callbacks as `StoreEvent` instead of `any`.

## [1.0.1]

### Changed
- **Breaking:** execution and hydration scheduling are subscriber-level policies. Removed global `execution` and `hydrationScheduler` options from `PluginOrchestratorOptions`; use `StoreSubscriberInterface.execution` and `StoreSubscriberInterface.hydrationScheduler`, while `subscriberExecution` remains available for name-based overrides.

## [1.0.0]

See the [migration guide](docs/migration-0.2.1-to-1.0.0.md) for changes
from 0.2.1, including examples for applications and subscriber authors.

### Added
- Added structured tracing through an optional `TracerHandler`, lazy payloads, store-scoped lifecycle groups and the `traceGroups` helpers. The separate `pinia-plugin-subscription-devtools` package provides a registry, journal, redaction and development panel.
- Added a shared store-event registry for subscribers and enhanced stores. Action events carry named payload fields and an invocation key; callback errors are reported without interrupting other consumers.
- Added `createPluginSubscriber()` for plain-object subscribers and protected `trace()` / `traceError()` helpers for subscriber and store subclasses.
- Added a state-snapshots package providing opt-in reset wrapping, reset callbacks and automatic or manual action rollback.
- Added `execution.order` for subscriber ordering and `deferredTraceGroupTimeout` for deferred hydration trace groups.
- Added an SSR demo, dedicated tracing documentation, and a migration guide.
- Added a published-artifact dependency leak check to the build and CI.

### Changed
- **Breaking:** renamed `PluginSubscriber`, `Store`, and `PluginSubscription` to `StoreSubscriber`, `EnhancedStore`, and `PluginOrchestrator`, exported from `pinia-plugin-subscription/helpers`. The subscriber interface is now `StoreSubscriberInterface` in `pinia-plugin-subscription/types`; other public types also move to that subpath.
- **Breaking:** class-based subscribers define `_name` and pass only the factory to `super()`. Enhanced store subclasses use `_name` instead of `_className`. Replace `storeInstance` with `getStoreInstance(store)` in lifecycle hooks.
- **Breaking:** subscriber `invoke()` receives an optional options object containing `createTracer` and `eventsRegistry` instead of a debug boolean; `hydrate()` and `afterHydration()` no longer receive that boolean.
- **Breaking:** reset wrapping, reset callbacks, rollback and their types move from the core to `pinia-plugin-state-snapshots`. Register its subscriber and opt in per store or globally. Replace `resetStoreCallback` with `$onResetStore()` or `onReset`; callbacks run after restoration.
- **Breaking:** replace debug name arrays, custom consoles and `debugLog()` / `logError()` with tracing. The core only emits events when a `tracerHandler` is configured; listeners control output and unmatched errors are reported to `console.error`.
- Route store events by event name and store instance instead of visiting unrelated subscribers.
- Subscribers are ordered by `execution.order` (default `9`; equal priorities retain declaration order). Deferred subscribers still run according to their hydration policy.
- `storeOnActionSubscription` receives the Pinia plugin context. Mutation callbacks share one `$subscribe` hook per store, with errors isolated. Action and mutation callback rejections are reported.
- `defineAStoreCtx()` types inferred enhanced-store extensions as `unknown`; specify a type through generics or `getEnhancedStore<T>()`.
- Refactored orchestration, scheduling, store hooks and tracing into focused collaborators. The demo now lives in `demo/`.
- Source maps are no longer published.

### Fixed
- Isolated subscriber delivery, deferred subscriptions, action callbacks and cleanup by store instance, including stores with the same `$id`; tracking keys avoid collisions between store IDs and names.
- Created separate enhanced-store setup contexts per Pinia instance, preventing extensions from being shared between SSR requests.
- Correlated rollback snapshots with individual action invocations, cleaned them up on disposal and emitted completion events when actions settle.
- Closed trace groups when callbacks fail or deferred hydration times out. Trace listener failures are isolated, filters receive metadata only, and redaction safely copies own `__proto__` keys.
- Updated the publish workflow to skip package versions already on npm, allowing a partially completed release to be retried.

### Removed
- **Breaking:** removed `createHydrationPlugin()`; use `createPlugin(subscribers, options)` for execution and hydration settings.
- **Breaking:** removed `getExtendingStore()` and the runtime fallback to `ctx.extensions.extending`; use `getEnhancedStore()` and `ctx.extensions.enhancedStore`.
- **Breaking:** removed `CustomConsole`, the old debug and console accessors and arguments, and the core reset callback contract.
- Removed internal performance-monitoring utilities.

## [0.2.1]

### Fixed
- Kept deferred action subscribers attached to the correct store after hydration, and scoped action/reset callbacks to each store so disposal and recreation do not leak callbacks.
- Preserved existing refs with falsy values when adding setup-store state.
- Made `stateKeys: []` restore the full state in both explicit and automatic rollback.

## [0.2.0]

### Added
- Added `StoreOptionsExtensions`, a centralized extension point for per-store plugin options: subscriber plugins can now type their own `storeOptions` keys through interface merging (`declare module 'pinia-plugin-subscription/types'`) instead of redeclaring pinia's `DefineStoreOptionsBase`, which would raise TS2717 type-conflict errors in consumer projects.
- Enabled Vitest typecheck tests (`*.test-d.ts`) so the `StoreOptionsExtensions` merging contract is validated at compile time alongside the runtime test suite.
- Added `docs/using-plugins.md`, a consumer-oriented guide: plugin registration, `defineAStore` / `defineAStoreCtx` reference (including TypeScript generics with JavaScript-first examples), `$reset`, state rollback, and SSR / Nuxt registration through `createHydrationPlugin`.
- Added `docs/authoring-plugins.md`, a plugin-author guide: `PluginSubscriberInterface` reference, the `PluginSubscriber` abstract class (including its `Instance` type parameter), the `Store` base class, execution policy & SSR best practices, and `StoreOptionsExtensions` augmentation.
- Documented the testing setup and the trust & supply-chain practices (GPG-signed commits, review-gated merges, npm provenance) in the README.

### Changed
- Restructured the documentation around the package's two audiences: the README is now a lightweight entry point that routes readers to the dedicated consumer and plugin-author guides.
- Added the `docs/` directory to the published package files so both guides ship with the npm tarball.

### Fixed
- Aligned the `$rollbackAfterFailure` public type with its implementation: action arguments are now passed as a single array (`$rollbackAfterFailure(params, [arg1, arg2])`, forwarded via `apply()`), instead of the documented variadic form that threw `TypeError: CreateListFromArrayLike called on non-object` at runtime.
- Fixed store typings lost when defining stores with `defineAStore`, `defineAStoreCtx`, `defineAStoreSetup` or `defineAStoreOptionApi`: state, getters and actions are now inferred from the store definition (setup function return or options object), exactly like pinia's `defineStore`, so IDEs list store members and display action prototypes. Explicit store/state generics (e.g. `defineAStore<Sto, Sta>`) remain supported for plugin-augmented stores and now type the store returned by `useStore()` — they were previously intersected onto the store definition itself, which left the returned store loosely typed.
- Added the public `DefineAStoreDefinition<Sto, Sta>` type: the store definition returned when explicit store/state generics are provided. It extends pinia's `StoreDefinition` so it stays assignable wherever a standard store definition is expected.
- Widened the `getDefineAStoreSetupContext` parameter to accept any store object, so fully inferred stores (without index signatures) can be passed without a cast.
- Fixed stores defined with explicit generics (`defineAStore<Sto, Sta>` / `defineAStoreCtx<Sto, Sta>`) exposing every non-state member as `any`: the state was intersected with pinia's `StateTree`, whose `any` index signature widened actions and broke IDE autocompletion. The state is now mapped through the new public `StrictStateTree<Sta>` type.

## [0.2.0-beta.0]

### Added
- Added automatic state rollback on action failure via the `rollbackAfterFailure` store option: the declared state keys are snapshotted before the action runs and restored through `$patch` when the action throws (sync or async).
- Added `$rollbackAfterFailure(params, ...args)` to `PiniaCustomProperties`, available on every store registered by the plugin, to run an action with an explicit snapshot/rollback wrapper.
- Added `RollbackActionParams` and `RollbackAfterFailureParams` types to the public API.

### Changed
- Action names starting with `_` or `$` are rejected by the rollback wrapper to protect internal store methods.
- Rollback tracking data (`rollbackAfterFailure` params and pending snapshots) is now cleaned up when a store is disposed, preventing memory leaks with dynamically created stores.

## [0.1.8]

### Added 
- Added `onError` parameter to `storeOnActionSubscription` method
- Added `onError` property to `StoreOnActionCallbackParameters` interface

### Changed
- Changing the directory structure

## [0.1.7]

### Changed
- Hardened SSR hydration sequencing so `hydrate()` always runs before `afterHydration()` and lifecycle errors are caught without breaking store registration.
- Improved reset-state cloning to avoid JSON-only pitfalls during `$reset`, including structured values such as `Map` and `Set`.
- Ensured tracking metadata is cleared when a store is disposed to prevent stale subscriber state.
- Tightened internal store checks to avoid `hasOwnProperty` collisions.
- Reduced library bundle overhead by stripping the Vue plugin from the library build and treeshaking the published bundle more aggressively.
- Added additive sub-exports for helper-only imports and a strict type-only public surface to keep the core API stable while improving bundle clarity.
- Added a real bundle-size check command to measure the emitted output before deciding whether a heavier split is justified : `npm run bundle:check`.
- Documented Nuxt / SSR best practices for `hydration: 'defer'`, `runtimeEnvironment`, and browser-only access in hydrated stores.

## [0.1.6]

### Added
- Added `execution` and `hydrationScheduler` support on `PluginSubscriber` / `PluginSubscriberInterface`.
- Added `createHydrationPlugin()` as the dedicated Nuxt / SSR hydration helper.
- Added `PluginOrchestratorOptions` for hydration-specific runtime overrides without changing the default `createPlugin()` API.
- Added optional `hydrate()` and `afterHydration()` lifecycle hooks to the subscriber and base `Store` contract for SSR-safe initialization logic.

### Changed
- The execution policy now defaults to the subscriber itself, with framework-specific overrides available only through the hydration helper.
- `PluginSubscription` resolves hydration timing from the subscriber before falling back to the global runtime scheduler.
- The base `Store` class now exposes lifecycle stubs so browser-only bootstrap code can be triggered after the plugin is accepted for execution instead of during construction.

### Fixed
- Avoided SSR hydration crashes by allowing client-only Pinia plugins to be skipped on the server or deferred on the client.
- Prevented browser-only initialization from running during server-side store creation by moving hydration bootstrap behind the subscriber lifecycle hooks.

## [0.1.5]

Minor change


## [0.1.4]

### Added
- Added `defineAStoreCtx()` with mandatory setup context argument for improved developer experience.
- Added `DefineAStoreSetupExtensions` with `enhancedStore` and `extending` extension keys.
- Added `getEnhancedStore()` and `setEnhancedStore()` helpers for context-based store enhancements.

### Changed
- `getDefineAStoreSetupContext()` now falls back to store ID lookup during plugin execution timing.
- `defineAStoreSetup()` now stores setup contexts only for stores with `storeOptions.enhancedStore = true`.
- `defineAStoreSetup()` now removes ID-indexed setup contexts after weak-map registration and on store disposal.
- Public exports now include `defineAStoreCtx`, `getEnhancedStore`, and `setEnhancedStore`.
- GitHub Actions now publishes GitHub pre-releases to npm with the `beta` dist-tag.

### Added
- Added a Vitest performance-oriented test for setup-context tracking behavior with and without `enhancedStore`.

### Deprecated
- `ctx.extensions.extending` is deprecated. Use `ctx.extensions.enhancedStore`.
- `getExtendingStore()` is deprecated. Use `getEnhancedStore()`.

## [0.1.3] - 2026-08-15

### Added
- Added setup context lookup by store ID before the store is registered in the `WeakMap`.
- Added the `DefineAStoreSetupContext` type with store ID and extension metadata.
- Added the `getExtendingStore()` helper to retrieve the extending store from a setup context.
- Exported `getExtendingStore()` from the public library entry point.
- Added test coverage for retrieving setup context by ID before store registration.

### Changed
- Stored setup contexts in an ID-indexed `Map` in addition to the store-indexed `WeakMap`.
- Added the protected static `Store.hasRequiredKeys()` helper.
- Promoted `DefineAStoreSetupContext` to the shared store types.

## [0.1.2] - 2026-08-09

### Fix
- Added export helper class and functions


## [0.1.1] - 2026-08-08

### Added
- Added a GitHub Actions workflow to run the test suite on every push and pull request.
- Added npm provenance-based publishing for improved supply-chain security.
- Added a CODEOWNERS file to require maintainer review for repository changes.
- Included documentation files in the published npm tarball to improve package quality signals.

### Changed
- Improved package metadata for npm publishing and discoverability.
- Documented the release and publishing process in the README.
- Added explicit package publishing configuration for public access and provenance.

### Security
- Improved release transparency by publishing with npm provenance.
- Added security and contribution documentation to the package contents.

## [0.1.0] - 2026-08-07

### Added
- **Core Plugin System:** `createPlugin()` function to create Pinia plugins from subscribers.
- **PluginSubscriber Class:** Abstract base class for creating reusable plugin subscribers.
- **Store Helper Class:** Wrapper around PiniaStore with utilities for state and subscription management.
- **PluginSubscriberInterface:** Interface for implementing custom subscribers.
- **Debug Mode:** Detailed logging support for plugin development and troubleshooting.
- **Reset Callbacks:** Custom store reset logic via `resetStoreCallback`.
- **Type Definitions:** Full TypeScript support with comprehensive type exports.
- **Test Suite:** Comprehensive Vitest coverage for all core functionality.
- **Documentation:** Complete README with API reference and examples.
- **MIT License:** Open source license for community use.

### Features
- Centralized subscriber registration for Pinia stores.
- `$reset` method added to all stores modified by the plugin.
- Support for store mutations and action subscriptions.
- Plugin-specific subscription management.
- State helper methods: `addToState()`, `stateHas()`, `getValue()`.
- Store helper methods: `storeHas()`.
- Performance monitoring utilities.
- Validation utilities for common object operations.

### Documentation
- Installation and usage examples.
- API reference for all public classes and functions.
- Contributing guidelines.
- Security policy.

[0.1.1]: https://github.com/AlxBDo/pinia-plugin-subscription/releases/tag/v0.1.1
[0.1.0]: https://github.com/AlxBDo/pinia-plugin-subscription/releases/tag/v0.1.0
