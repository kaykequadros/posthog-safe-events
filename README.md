# posthog-safe-events

Typed product analytics for [PostHog](https://posthog.com), with personal data kept out.

Built for products in regulated fields, such as health, finance and education, where personal data must not reach the analytics tool. It is just as useful anywhere you want that guarantee.

- **One catalog of events.** Every event and its properties are declared once, with [Zod](https://zod.dev). A typo in an event name, a wrong value or an extra property fails at compile time and again at runtime.
- **Personal data scrubbed before it leaves.** Emails, card numbers and Brazilian CPF and CNPJ numbers (including the new alphanumeric CNPJ) are redacted. Sensitive keys such as `email` and `phone` are dropped. URLs lose their query strings and IDs. Detectors are pluggable, so you can add your country's documents.
- **Identity left alone.** `distinct_id`, `$session_id`, `$groups` and the other identity keys are never rewritten, so funnels, retention and replays keep working.
- **A lint rule** that blocks raw `posthog.capture(...)` calls, so the catalog stays the only way in.

> Unofficial. Not affiliated with or endorsed by PostHog.

## Why

Analytics code tends to fail quietly. Someone adds `posthog.capture('Signup Complete', { email })` in a hurry, and the funnel splits in two, the dashboard stays empty, and an email address now sits in a third-party system. Nobody notices for weeks.

This package moves those mistakes to where they are cheap to fix: the editor, the linter and the test suite.

The approach comes from the analytics layer of a health product I build and run in production, used by therapy clinics in Brazil under the LGPD. There, the rule was simple: no personal or health data in analytics, ever. This repository is a generic rewrite of that layer, not the code that runs there.

That product also taught the less obvious half of the lesson, which is in [ADR 0002](docs/adr/0002-never-rewrite-identity-keys.md): a scrubber that is too eager breaks your data as surely as one that is too lax.

## Install

```bash
npm install posthog-safe-events zod
```

It requires Node.js 22.12 or later and Zod 4. The lint rule needs ESLint 9 or 10.

## Usage

### 1. Declare the catalog

```ts
// analytics/catalog.ts
import { z } from 'zod';
import { defineCatalog } from 'posthog-safe-events';

export const catalog = defineCatalog({
  signup_completed: z.object({
    method: z.enum(['email', 'google']),
  }),
  report_generated: z.object({
    report_type: z.enum(['monthly', 'yearly']),
    pages: z.number().int().positive(),
  }),
});
```

Event names must be lower snake_case. Top-level `z.object` schemas are made strict, so an undeclared property is rejected instead of being sent. For nested objects, use `z.strictObject` yourself. An explicit `z.looseObject` is left as you wrote it.

### 2. Send events through the tracker

```ts
// analytics/tracker.ts
import { posthog } from 'posthog-js';
import { createBeforeSend, createTracker } from 'posthog-safe-events';
import { catalog } from './catalog';

posthog.init('<ph_project_token>', {
  api_host: 'https://us.i.posthog.com',
  before_send: createBeforeSend({ catalog }),
});

export const tracker = createTracker({
  catalog,
  // eslint-disable-next-line posthog-safe-events/no-raw-capture
  send: (event, properties) => posthog.capture(event, properties),
  onInvalid: import.meta.env.DEV ? 'throw' : 'drop', // Vite; use your bundler's dev flag
});
```

```ts
tracker.track('report_generated', { report_type: 'monthly', pages: 4 }); // ok

tracker.track('report_generate', { report_type: 'monthly', pages: 4 });
//            ~~~~~~~~~~~~~~~~~ not in the catalog

tracker.track('signup_completed', { method: 'google', email: user.email });
//                                                    ~~~~~ not declared
```

On the server, create the tracker per request with `posthog-node` (see [`examples/server.ts`](examples/server.ts)). The `before_send` hook is for posthog-js only.

If the scrubber removes a property you declared (for example an `email` field), the event is still sent without it, and `onIssue` receives a `property_removed` report.

### 3. Turn on the lint rule

```js
// eslint.config.js
import posthogSafeEvents from 'posthog-safe-events/eslint';

export default [posthogSafeEvents.configs.recommended];
```

The rule reports any use of `capture` (and posthog-node's `captureImmediate`) on a PostHog client:

- calls such as `posthog.capture(...)`, `posthog?.capture(...)`, `posthog!.capture(...)` and `usePostHog().capture(...)`;
- references such as `items.forEach(posthog.capture)`;
- destructuring such as `const { capture } = posthog`;
- variables assigned from a client in the same file.

If your code holds the client under other names, list them with `clientNames` and `clientFactories`. Disable the rule in the one file that wraps the client.

## What the scrubber does

`scrubProperties` runs inside the tracker. `createBeforeSend` applies it to every event posthog-js sends. That includes autocapture (with `href` attributes in `$elements_chain`), pageviews, heatmaps (keyed by URL) and `$set` and `$set_once` from `identify`.

| Input                                    | Output                                  |
| ---------------------------------------- | --------------------------------------- |
| `{ email: 'a@b.co', plan: 'pro' }`       | `{ plan: 'pro' }`                       |
| `{ note: 'reply to a@b.co' }`            | `{ note: 'reply to [redacted:email]' }` |
| `'CPF 529.982.247-25'`                   | `'CPF [redacted:cpf]'`                  |
| `'https://app.io/patients/42?ref=x#top'` | `'https://app.io/patients/:id'`         |
| `'https://app.io/#/patients/42'`         | `'https://app.io/#/patients/:id'`       |
| `{ has_phone: true }`                    | `{ has_phone: true }`                   |
| `{ distinct_id: 'u_123' }`               | `{ distinct_id: 'u_123' }`              |

Numbers are checked before they are redacted, which keeps false positives low:

- CPF and CNPJ matches must have valid check digits.
- Card numbers must pass Luhn, start with 2 to 6, have 15 to 19 digits and be written as cards are printed (contiguous, in groups of four, or 4-6-5), so millisecond timestamps and lists of small numbers never match.
- Digit runs joined to letters, dots or dashes (UUIDs, hashes, decimals) are left alone, and compact `YYYYMMDDHHMMSS` timestamps are not taken for CNPJs.

Some things are kept on purpose:

- Booleans and `null` under sensitive keys, such as `has_phone: true`, say nothing about a person.
- PostHog's own `$` keys, such as `$feature/verify-email`, are feature flags, not emails.
- `Date`, `URL` and class instances are scrubbed as the JSON they become.

Phone numbers are ambiguous without context, so their detector is opt-in:

```ts
import { defaultDetectors, phoneDetector } from 'posthog-safe-events';

createBeforeSend({ scrub: { detectors: [...defaultDetectors, phoneDetector] } });
```

Survey and product tour events, which posthog-js sends without a `$` prefix, always pass the catalog check. Other names can be allowed with `allowEvents`.

When an identity value looks like personal data (for example a `distinct_id` that is an email), it is **kept** and reported through `onIssue`. Masking it would merge every user into one person. The fix belongs where you call `identify`.

### Failure behaviour

- `track()` never throws for runtime problems. If scrubbing or `send` fails, the event is dropped and reported.
- Unknown events and invalid properties throw only when you choose `onInvalid: 'throw'`. Use that in development and tests.
- The `before_send` hook never throws. If scrubbing fails, it drops the event (fails closed), because losing one event is better than leaking personal data. See [ADR 0003](docs/adr/0003-fail-closed-in-production.md).
- Issue reports carry property paths and error codes, never the rejected values. Record keys in paths are masked as `*`.

## Limits

This is defence in depth, not a compliance guarantee. Keep personal data out of events in the first place.

- Free text can hide personal data that no pattern catches, such as names or addresses in prose. Do not send free text.
- Path segments made of words, like `/patients/maria-silva`, look the same as route names. Send your router's route template when you can.
- Numbers are not pattern-checked, only strings. A document number sent as a number gets through.
- A 15 to 19 digit ID that starts with 2 to 6 can pass Luhn by chance and be redacted as a card.
- Card numbers grouped in other ways, such as `41 11 1111 1111 1111`, are not detected.
- Emails with rare characters in the local part, such as `!` or `{`, are not detected.
- Object keys are scrubbed too, because heatmap data is keyed by URL. When two keys become the same, arrays are concatenated; otherwise the first value wins.
- Group properties sent by `group()` are scrubbed like person properties, so a group's `name` is dropped. Send a non-personal label under another key if you need one.
- Session replay (`$snapshot`) is skipped by default. Mask it with PostHog's own replay settings.
- The lint rule is syntactic. It cannot follow a client passed in as a parameter under another name.

## How this relates to PostHog's schema management

PostHog has [schema management](https://posthog.com/docs/product-analytics/schema-management), which can generate a typed client from schemas defined in PostHog and enforce them at ingestion. If you want PostHog to be the source of truth, use that.

This package takes a different angle:

- **Code first.** The catalog lives in your repository, so analytics changes are reviewed in the same pull request as the feature.
- **Privacy at the edge.** Scrubbing runs in your app, before data leaves the browser or the server.
- **Fits with schema management.** The scrubber and the lint rule are useful on their own, alongside generated types.

## Development

```bash
npm install
npm run verify   # format, typecheck, lint, tests with coverage, build, package checks
```

- The tests include:
  - property-based tests (fast-check) for idempotence, identity preservation and leaks, checked against the raw input rather than the detectors;
  - linear-time checks on long strings, so the scrubber cannot stall the main thread;
  - type-level tests that run in `npm run typecheck`.
- The examples are type-checked against the real `posthog-js` and `posthog-node` types and linted with this package's own rule.
- Design decisions are recorded in [`docs/adr`](docs/adr).

## License

[MIT](LICENSE)
