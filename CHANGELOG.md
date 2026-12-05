# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.1] - 2026-12-05

### Fixed

- A card number next to another group of digits (`2 4111 1111 1111 1111`) was not redacted: the longer match failed Luhn and the search skipped past it. Rejected matches now fall back to shorter matches from the same start and to later starts.
- Card numbers are matched in the formats cards are printed in (contiguous, groups of four, or 4-6-5), so a list of small numbers is no longer read as a card.
- Scrubbing was not idempotent when a key had been redacted: a second pass dropped `[redacted:email]` because it ends with "email".

### Tests

- Property test that hides personal data at random depths, inside arrays and objects, as raw and percent-encoded URL query values, in fragments and in `href` attributes.
- Example test for query strings and sensitive keys inside arrays of objects.
- The leak property test checks the scrubbed strings rather than their JSON, where an escaped line break could look like an email.

## [0.1.0] - 2026-12-05

### Added

- `defineCatalog`, with strict object schemas and validation of event names.
- `createTracker`, with typed `track()`, runtime validation, scrubbing, a fail-safe send and `property_removed` reports.
- `createBeforeSend`, a posthog-js `before_send` hook that scrubs properties, `$set` and `$set_once`, and can drop custom events that are not in the catalog. PostHog's survey and product tour events always pass.
- `scrubProperties`, with detectors for email, CPF, CNPJ (numeric and alphanumeric), card numbers and phone numbers (opt-in), URL and object-key sanitising, and identity-key preservation (including `$group_key` and `alias`).
- The ESLint rule `no-raw-capture` (calls, references, destructuring, TypeScript wrappers, `captureImmediate`) and the `recommended` flat config.
