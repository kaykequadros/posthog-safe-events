import { describe, expect, it, vi } from 'vitest';
import { CIRCULAR, TRUNCATED, phoneDetector, scrubProperties } from '../src/index.js';

describe('scrubProperties: what must not leave', () => {
  it('drops values under sensitive keys, whatever their spelling', () => {
    const result = scrubProperties({
      email: 'a@b.co',
      user_email: 'a@b.co',
      contactPhone: '+5531999998888',
      'Card-Number': '4111111111111111',
      name: 'Maria',
      plan: 'pro',
    });
    expect(result).toEqual({ plan: 'pro' });
  });

  it('redacts personal data inside free-text values', () => {
    expect(scrubProperties({ note: 'reply to a@b.co' })).toEqual({
      note: 'reply to [redacted:email]',
    });
  });

  it('cleans URLs anywhere in the payload, including nested ones', () => {
    const result = scrubProperties({
      $current_url: 'https://app.example.com/patients/123?cpf=52998224725',
      $web_vitals_LCP_event: { $current_url: 'https://app.example.com/clinics/77/agenda' },
    });
    expect(result).toEqual({
      $current_url: 'https://app.example.com/patients/:id',
      $web_vitals_LCP_event: { $current_url: 'https://app.example.com/clinics/:id/agenda' },
    });
  });

  it('walks arrays', () => {
    expect(scrubProperties({ tags: ['ok', 'x@y.io'] })).toEqual({
      tags: ['ok', '[redacted:email]'],
    });
  });

  it('cleans query strings and sensitive keys inside arrays of objects, at any depth', () => {
    const result = scrubProperties({
      items: [
        { target: 'https://a.io/x?email=a@b.co', email: 'a@b.co', qty: 2 },
        ['/r/42?cpf=52998224725', 'ok'],
        'ping a@b.co',
      ],
      deep: { list: [{ pages: [{ url: 'https://a.io/p?token=s3cr3t#maria@example.com' }] }] },
    });
    expect(result).toEqual({
      items: [{ target: 'https://a.io/x', qty: 2 }, ['/r/:id', 'ok'], 'ping [redacted:email]'],
      deep: { list: [{ pages: [{ url: 'https://a.io/p' }] }] },
    });
  });

  it('applies custom detectors and sensitive keys', () => {
    const result = scrubProperties(
      { note: 'call +5531999998888', clinic_code: 'abc' },
      { detectors: [phoneDetector], sensitiveKeys: { exact: ['clinic_code'], suffixes: [] } },
    );
    expect(result).toEqual({ note: 'call [redacted:phone]' });
  });

  it('can leave URLs alone', () => {
    const url = 'https://x.io/a/1?b=2';
    expect(scrubProperties({ url }, { sanitizeUrls: false })).toEqual({ url });
  });
});

describe('scrubProperties: what must stay', () => {
  it('keeps identity keys untouched, even when they look like personal data', () => {
    const properties = {
      distinct_id: 'user@example.com',
      $session_id: '0192f3a4-aaaa-7bbb-8ccc-1234567890ab',
      $groups: { clinic: '01J9Z8Q4R6ZKX2M3N4P5Q6R7S8' },
      token: 'phc_project_token',
    };
    expect(scrubProperties(properties)).toEqual(properties);
  });

  it('reports identity objects that contain personal data', () => {
    const onIdentityPii = vi.fn();
    scrubProperties({ $groups: { company: '11.222.333/0001-81' } }, { onIdentityPii });
    expect(onIdentityPii).toHaveBeenCalledWith('$groups', ['cnpj']);
  });

  it('exempts no key when identityKeys is empty', () => {
    expect(scrubProperties({ token: 'a@b.co' }, { identityKeys: [] })).toEqual({
      token: '[redacted:email]',
    });
  });

  it('reports identity values that look like personal data', () => {
    const onIdentityPii = vi.fn();
    scrubProperties({ distinct_id: 'user@example.com', $device_id: 'abc' }, { onIdentityPii });
    expect(onIdentityPii).toHaveBeenCalledExactlyOnceWith('distinct_id', ['email']);
  });

  it('treats identity keys as ordinary data below the top level', () => {
    expect(scrubProperties({ form: { token: 'a@b.co' } })).toEqual({
      form: { token: '[redacted:email]' },
    });
  });

  it('keeps distinct users distinct', () => {
    const ids = ['u_1', 'u_2', '9b2f4c1e-52f8-4c2e-9a1d-3e5f7a9b1c2d'];
    const scrubbed = ids.map((id) => scrubProperties({ distinct_id: id })['distinct_id']);
    expect(new Set(scrubbed).size).toBe(ids.length);
  });

  it('keeps product properties that only look sensitive', () => {
    const properties = {
      plan_name: 'pro',
      event_name: 'x',
      report_type: 'monthly',
      pages: 12,
      created_at: '2026-12-05T10:00:00.000Z',
      amount_cents: 129900,
      is_trial: false,
      empty: null,
    };
    expect(scrubProperties(properties)).toEqual(properties);
  });

  it('keeps feature flags, booleans and SDK fields whose names only look sensitive', () => {
    const properties = {
      '$feature/verify-email': 'test',
      '$feature/collect-phone': true,
      has_phone: true,
      marketing_email: false,
      phone_verified_at: null,
      $web_vitals_LCP_event: { name: 'LCP', value: 1200 },
    };
    expect(scrubProperties(properties)).toEqual(properties);
  });

  it('still drops sensitive values that are strings or numbers', () => {
    expect(scrubProperties({ phone: 31999998888, user_email: 'a@b.co', ok: 1 })).toEqual({ ok: 1 });
  });
});

describe('scrubProperties: values the SDK serialises', () => {
  it('scrubs URLs and Dates as the strings they become', () => {
    const result = scrubProperties({
      page: new URL('https://a.io/r/42?email=maria@example.com&token=abc'),
      at: new Date('2026-12-05T00:00:00Z'),
    });
    expect(result).toEqual({ page: 'https://a.io/r/:id', at: '2026-12-05T00:00:00.000Z' });
  });

  it('scrubs class instances by their fields', () => {
    class Patient {
      constructor(
        readonly email: string,
        readonly note: string,
      ) {}
    }
    expect(scrubProperties({ p: new Patient('a@b.co', 'cpf 529.982.247-25') })).toEqual({
      p: { note: 'cpf [redacted:cpf]' },
    });
  });

  it('scrubs what toJSON returns', () => {
    const value = { toJSON: () => ({ email: 'a@b.co', plan: 'pro' }) };
    expect(scrubProperties({ value })).toEqual({ value: { plan: 'pro' } });
  });

  it('drops functions and symbols, which are never serialised', () => {
    expect(scrubProperties({ fn: () => 'a@b.co', sym: Symbol('x'), ok: 1 })).toEqual({ ok: 1 });
  });

  it('cleans URLs inside text and autocapture href attributes', () => {
    const chain =
      'a:text="Join"href="/invite?email=maria%40example.com&token=s3cr3t"attr__href="/invite?email=maria%40example.com"';
    expect(
      scrubProperties({ $elements_chain: chain, note: 'see https://x.io/p/9?k=v now' }),
    ).toEqual({
      $elements_chain: 'a:text="Join"href="/invite"attr__href="/invite"',
      note: 'see https://x.io/p/:id now',
    });
  });
});

describe('scrubProperties: keys', () => {
  it('scrubs personal data in keys', () => {
    expect(scrubProperties({ votes: { 'a@b.co': 1, other: 2 } })).toEqual({
      votes: { '[redacted:email]': 1, other: 2 },
    });
  });

  it('is stable when a key was itself redacted (found by fast-check)', () => {
    const once = scrubProperties({ '0@0.AA': 0 });
    expect(once).toEqual({ '[redacted:email]': 0 });
    expect(scrubProperties(once)).toEqual(once);
  });

  it('keeps the first value when two non-array values collide', () => {
    expect(scrubProperties({ m: { '/a/1': 'first', '/a/2': 'second' } })).toEqual({
      m: { '/a/:id': 'first' },
    });
  });

  it('does not let a __proto__ key change the prototype', () => {
    const input = JSON.parse('{"__proto__": {"polluted": true}, "ok": 1}') as Record<
      string,
      unknown
    >;
    const result = scrubProperties(input);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.hasOwn(result, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});

describe('scrubProperties: robustness', () => {
  it('does not mutate its input', () => {
    const input = { email: 'a@b.co', nested: { note: 'a@b.co' } };
    const copy = structuredClone(input);
    scrubProperties(input);
    expect(input).toEqual(copy);
  });

  it('replaces cycles instead of recursing forever', () => {
    const node: Record<string, unknown> = { label: 'root' };
    node['self'] = node;
    expect(scrubProperties({ node })).toEqual({ node: { label: 'root', self: CIRCULAR } });
  });

  it('keeps shared references that are not cycles', () => {
    const shared = { a: 1 };
    expect(scrubProperties({ x: shared, y: shared })).toEqual({ x: { a: 1 }, y: { a: 1 } });
  });

  it('truncates very deep values', () => {
    expect(scrubProperties({ a: { b: { c: 1 } } }, { maxDepth: 1 })).toEqual({
      a: { b: TRUNCATED },
    });
  });

  it('handles objects without a prototype', () => {
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { note: 'a@b.co' });
    expect(scrubProperties({ bare })).toEqual({ bare: { note: '[redacted:email]' } });
  });
});
