# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-05

### Added

- `defineCatalog`, with strict object schemas and validation of event names.
- `createTracker`, with typed `track()`, runtime validation, scrubbing, a fail-safe send and `property_removed` reports.
- `createBeforeSend`, a posthog-js `before_send` hook that scrubs properties, `$set` and `$set_once`, and can drop custom events that are not in the catalog. PostHog's survey and product tour events always pass.
- `scrubProperties`, with detectors for email, CPF, CNPJ (numeric and alphanumeric), card numbers and phone numbers (opt-in), URL and object-key sanitising, and identity-key preservation (including `$group_key` and `alias`).
- The ESLint rule `no-raw-capture` (calls, references, destructuring, TypeScript wrappers, `captureImmediate`) and the `recommended` flat config.
