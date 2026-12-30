# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Add `$onResetStore(callback)` to register and unsubscribe per-store reset callbacks.
- `rollbackAfterFailure: true` enables manual rollback without automatic snapshots; the subscriber's `rollbackAfterFailure` flag enables it for all stores.

### Changed
- Run the subscriber at order `0`, expose reset subscriptions during initialization, and capture reset state once at the end of synchronous plugin execution.
- Reset callbacks run before restoration and receive the current store and an isolated, deeply readonly-typed clone of the captured initial state. Async callback failures are logged without delaying the synchronous reset.
- Publish generic diagnostic events without depending on core trace-group helpers.
- The subscriber creates a per-store `StateSnapshots` wrapper only when `overrideReset` or `rollbackAfterFailure` is enabled. Manual rollback is no longer installed for stores without either option; reset callbacks are installed only with reset wrapping.
- Uses `StoreSubscriber` and the shared store-event registry from `pinia-plugin-subscription`; see `package.json` for the declared peer dependency range.
- Automatic rollback now logs restoration failures and preserves the original action error; manual rollback still propagates both errors in an `AggregateError`.
- The former `onResetStore` store option is replaced by `onReset` and `$onResetStore(callback)`. The subscriber requires `overrideReset` or `rollbackAfterFailure`; when enabled, `onReset` also installs the reset wrapper.
