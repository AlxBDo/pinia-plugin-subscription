# Changelog

## [Unreleased]

### Added
- Add a resource subscriber with configurable repository mappings, collection criteria, request concurrency, debounce and refresh.

### Changed
- Merge subscriber and store configuration in the resource subscriber and use the standard enhanced-store initialization lifecycle.
- Default periodic refresh targets to `latest` concurrency unless a configured default or mapping policy overrides it.
