# Contributing

Thanks for taking the time to help.

## Setup

```bash
npm install
npm run verify
```

`verify` runs everything CI runs:

- formatting;
- type checking, including type-level tests;
- lint;
- tests with coverage thresholds;
- build;
- package checks (`publint` and `attw`).

## Making a change

- Open an issue first for anything bigger than a small fix, so we can agree on the approach.
- Add or update tests. Scrubbing changes need tests in both directions: what must be removed, and what must stay.
- Record design decisions that change behaviour as a new ADR in `docs/adr`.
- Add a line under `Unreleased` in `CHANGELOG.md`.
- Keep pull requests small and focused.

## Reporting false positives or misses

A detector that redacts too much or too little is a bug. Please include a minimal string that reproduces it, with made-up data. Never post real personal data in an issue.
