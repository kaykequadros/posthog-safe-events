# 2. Never rewrite identity keys

- Status: accepted
- Date: 2026-12-05

## Context

PostHog ties events together through a few keys:

- `distinct_id`;
- `$device_id`;
- `$session_id`;
- `$window_id`;
- `$groups`, and the rest of the list in `DEFAULT_IDENTITY_KEYS`.

An earlier, in-house scrubber treated these like any other value. A pre-deploy check caught that it would have replaced every user ID and every group ID with the same placeholder. Funnels, retention and per-account analysis would all have collapsed into a single "person", silently.

## Decision

- Top-level identity keys of SDK event properties are copied as they are. Nested keys with the same names get ordinary treatment, because there they are ordinary data.
- The exemption does not apply to data the app writes itself: the tracker's event properties and the person properties in `$set` and `$set_once`. There, a key called `token` or `alias` is just a field, and it is scrubbed.
- If an identity value matches a personal-data detector, the value is kept and the problem is reported through `onIssue`. The fix belongs where the ID is chosen, in the call to `identify`.
- Tests check both directions:
  - what must not leave (personal data);
  - what must stay (identity, product properties such as `plan_name`, timestamps).
- A property-based test asserts that identity keys survive any input.

## Consequences

- A team that uses email addresses as distinct IDs gets a warning, not a fix. That is deliberate: replacing the ID would break their data without telling them.
- Adding a new identity key means adding it to `DEFAULT_IDENTITY_KEYS`, or passing `identityKeys`.
