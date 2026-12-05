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
          const output = JSON.stringify(scrubProperties({ note: text, nested: { [text]: 1 } }));
          expect(output).not.toContain(pii);
          expect(detectPii(output, defaultDetectors)).toEqual([]);
        },
      ),
    );
  });
});
