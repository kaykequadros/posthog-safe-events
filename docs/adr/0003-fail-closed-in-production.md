# 3. Fail safe in production, loud in development

- Status: accepted
- Date: 2026-12-05

## Context

An analytics library sits on the product's hot paths: signup, checkout, report generation. It must never break them. A bug inside the library, however, must not become a privacy leak either.

## Decision

- `track()` never throws for runtime problems. A failure while scrubbing or inside `send` drops the event and reports it.
- Programmer errors (an unknown event, invalid properties) are handled by `onInvalid`:
  - `'drop'` by default;
  - `'throw'` when the app opts in, typically in development and tests.
- `createBeforeSend` never throws. If scrubbing fails, the event is dropped (fail closed).
- A callback passed as `onIssue` that throws is contained, too.
- Issue messages contain property paths and Zod error codes, never values, because messages end up in logs.

## Consequences

- In production, a broken schema costs data points, not user flows. The `onIssue` callback is the place to count and alert on dropped events.
- Teams must remember to use `onInvalid: 'throw'` in development to see mistakes early. The README shows it in the setup example.
