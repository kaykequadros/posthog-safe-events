import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IDENTITY_KEYS,
  defaultDetectors,
  detectPii,
  scrubProperties,
} from '../src/index.js';

const jsonRecord = fc.dictionary(fc.string(), fc.jsonValue(), { maxKeys: 8 });

const piiString = fc.oneof(
  // Everyday addresses; the detector does not cover rare RFC characters such as `!` or `{`.
  fc.stringMatching(/^[a-z0-9][a-z0-9._+-]{0,15}@[a-z0-9-]{1,10}\.[a-z]{2,6}$/),
  fc.constantFrom('529.982.247-25', '52998224725', '11.222.333/0001-81', '4111 1111 1111 1111'),
);

describe('scrubProperties properties', () => {
  it('is idempotent', () => {
    fc.assert(
      fc.property(jsonRecord, (record) => {
        const once = scrubProperties(record);
        expect(scrubProperties(once)).toEqual(once);
      }),
    );
  });

  it('never changes identity keys', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...DEFAULT_IDENTITY_KEYS),
        fc.jsonValue(),
        jsonRecord,
        (key, value, rest) => {
          const result = scrubProperties({ ...rest, [key]: value });
          expect(result[key]).toEqual(value);
        },
      ),
    );
  });

  it('leaves no known personal data behind at any depth, inside arrays or URL query strings', () => {
    // Where the personal data sits in a string: free text, a query value (raw or
    // percent-encoded) or a fragment of a URL, or an `href` in autocapture's chain.
    const placement = fc.constantFrom(
      (pii: string) => `note ${pii} end`,
      (pii: string) => `https://app.example.com/p/1?q=${pii}&ref=x`,
      (pii: string) => `https://app.example.com/p/1?q=${encodeURIComponent(pii)}`,
      (pii: string) => `/invite?to=${encodeURIComponent(pii)}#${pii}`,
      (pii: string) => `see https://app.example.com/r?e=${pii} now`,
      (pii: string) => `a:href="/invite?email=${encodeURIComponent(pii)}"`,
    );
    // Containers to wrap the string in, innermost first. Keys are ordinary data
    // keys, so neither the sensitive-key nor the identity-key rules decide the outcome.
    const wrapper = fc.constantFrom(
      (inner: unknown) => [inner],
      (inner: unknown) => ['ok', inner, 1],
      (inner: unknown) => ({ items: inner }),
      (inner: unknown) => ({ meta: { list: [inner] } }),
    );
    fc.assert(
      fc.property(
        piiString,
        placement,
        fc.array(wrapper, { maxLength: 8 }),
        (pii, place, wrappers) => {
          const nested = wrappers.reduce<unknown>((inner, wrap) => wrap(inner), place(pii));
          // A high maxDepth so the walk reaches the string instead of truncating above it.
          const output = JSON.stringify(scrubProperties({ payload: nested }, { maxDepth: 64 }));
          expect(output).not.toContain(pii);
          expect(output).not.toContain(encodeURIComponent(pii));
          expect(output).not.toContain('[truncated]');
        },
      ),
      { numRuns: 500 },
    );
  });

  it('leaves no known personal data behind, in values or keys', () => {
    // The oracle is the raw input, not the detectors: none of these strings may survive.
    const separator = fc.constantFrom(' ', '(', ')', ',', ';', ':', '"', '\n', '<', '>');
    fc.assert(
      fc.property(
        fc.string(),
        separator,
        piiString,
        separator,
        fc.string(),
        (before, open, pii, close, after) => {
          const text = `${before}${open}${pii}${close}${after}`;
          const result = scrubProperties({ note: text, nested: { [text]: 1 } });
          expect(JSON.stringify(result)).not.toContain(pii);
          // Check the strings themselves, not their JSON: escaping turns a line break
          // into `\n`, and `\n@-.AA` would then read as an email that is not there.
          const strings = [String(result['note']), ...Object.keys(result['nested'] as object)];
          for (const value of strings) expect(detectPii(value, defaultDetectors)).toEqual([]);
        },
      ),
    );
  });
});
