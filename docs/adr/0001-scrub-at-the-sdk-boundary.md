# 1. Scrub personal data at the SDK boundary

- Status: accepted
- Date: 2026-12-05

## Context

Personal data reaches analytics through several doors:

- custom events;
- autocapture of clicks and page text;
- pageview URLs;
- person properties set by `identify`;
- web vitals payloads, which carry their own URLs.

Reviewing each call site does not scale. A single forgotten one sends an email address or a document number to a third party.

## Decision

Scrub in two places, both inside the app:

1. `createTracker` validates custom events against the catalog, then scrubs them.
2. `createBeforeSend` scrubs everything posthog-js is about to send, using its `before_send` hook.

The scrubber drops values under sensitive keys and redacts known patterns in strings. It also strips query strings and ID-like segments from URLs.

## Consequences

- Personal data is filtered before it leaves the device or the server, not afterwards in the analytics tool.
- The scrubber costs some CPU on every event. That is acceptable for analytics volumes. Session replay snapshots are skipped by default because of their size.
- Detection is pattern-based, so it is best effort. The README says so, and the primary rule stays the same: do not put personal data in events.
