import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CatalogError, defineCatalog, getEventSchema } from '../src/index.js';
import { catalog } from './fixtures.js';

describe('defineCatalog', () => {
  it.each(['Signup', 'signup-completed', 'signupCompleted', '$pageview', '1st_event', 'a__b', ''])(
    'rejects the event name %j',
    (name) => {
      expect(() => defineCatalog({ [name]: z.object({}) })).toThrow(CatalogError);
    },
  );

  it('accepts lower snake_case names', () => {
    expect(() => defineCatalog({ report_v2_generated: z.object({}) })).not.toThrow();
  });

  it('makes object schemas strict', () => {
    const schema = getEventSchema(catalog, 'report_generated');
    expect(schema?.safeParse({ report_type: 'monthly', pages: 1, email: 'a@b.co' }).success).toBe(
      false,
    );
  });

  it('keeps objects the author made loose', () => {
    const custom = defineCatalog({ raw_event: z.looseObject({ a: z.string() }) });
    expect(custom.raw_event.safeParse({ a: 'x', extra: 1 }).success).toBe(true);
  });

  it('keeps non-object schemas as they are', () => {
    const record = z.record(z.string(), z.number());
    const custom = defineCatalog({ scores_updated: record });
    expect(custom.scores_updated).toBe(record);
  });

  it('returns a frozen catalog', () => {
    expect(Object.isFrozen(catalog)).toBe(true);
  });
});

describe('getEventSchema', () => {
  it('finds declared events only', () => {
    expect(getEventSchema(catalog, 'app_opened')).toBeDefined();
    expect(getEventSchema(catalog, 'nope')).toBeUndefined();
    expect(getEventSchema(catalog, 'constructor')).toBeUndefined();
    expect(getEventSchema(catalog, 'toString')).toBeUndefined();
  });
});
