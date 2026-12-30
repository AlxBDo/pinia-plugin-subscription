# Changelog

## [Unreleased]

### Added
- Add a resource subscriber with configurable repository mappings, collection criteria, request concurrency, debounce and refresh.
- Publish `resource:success`, `resource:error` and `resource:cancelled` events for each started request, with `RESOURCE_EVENTS` and `ResourceEventPayload`.
- Add `$resource.onEvent` for typed, instance-scoped request events with automatic Vue scope and store cleanup.

### Changed
- Use the subscription package's default subscriber execution order instead of `-1`.
- Merge subscriber and store configuration in the resource subscriber and use the standard enhanced-store initialization lifecycle.
- Default periodic refresh targets to `latest` concurrency unless a configured default or mapping policy overrides it.
