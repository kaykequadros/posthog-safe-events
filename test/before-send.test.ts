import type { BeforeSendFn, CaptureResult } from 'posthog-js';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createBeforeSend } from '../src/index.js';
import type { BeforeSendIssue } from '../src/index.js';
import { catalog } from './fixtures.js';

function event(overrides: Partial<CaptureResult> = {}): CaptureResult {
  return {
    uuid: '0192f3a4-aaaa-7bbb-8ccc-1234567890ab',
    event: '$pageview',
    properties: {
      distinct_id: 'u_123',
      $session_id: 's_1',
      $current_url: 'https://app.example.com/patients/42?email=a@b.co',
    },
    ...overrides,
  };
}

describe('createBeforeSend', () => {
  it('is a valid posthog-js before_send hook', () => {
    expectTypeOf(createBeforeSend()).toExtend<BeforeSendFn>();
  });

  it('scrubs properties and keeps identity', () => {
    const result = createBeforeSend()(event());
    expect(result?.properties).toEqual({
      distinct_id: 'u_123',
      $session_id: 's_1',
      $current_url: 'https://app.example.com/patients/:id',
    });
    expect(result?.uuid).toBe('0192f3a4-aaaa-7bbb-8ccc-1234567890ab');
  });

  it('scrubs person properties set by identify', () => {
    const result = createBeforeSend()(
      event({
        event: '$identify',
        $set: { email: 'a@b.co', plan: 'pro' },
        $set_once: { first_url: 'https://x.io/?utm=1', name: 'Maria' },
      }),
    );
    expect(result?.$set).toEqual({ plan: 'pro' });
    expect(result?.$set_once).toEqual({ first_url: 'https://x.io/' });
  });

  it('keeps group identity on $groupidentify, even when the key is a CNPJ', () => {
    const result = createBeforeSend()(
      event({
        event: '$groupidentify',
        properties: {
          distinct_id: 'u_123',
          $group_type: 'company',
          $group_key: '11.222.333/0001-81',
          $group_set: { name: 'Acme', plan: 'pro', billing_email: 'a@b.co' },
        },
      }),
    );
    expect(result?.properties).toEqual({
      distinct_id: 'u_123',
      $group_type: 'company',
      $group_key: '11.222.333/0001-81',
      $group_set: { plan: 'pro' },
    });
  });

  it('keeps both IDs on $create_alias', () => {
    const properties = { distinct_id: 'u_123', alias: '9b2f4c1e-52f8-4c2e-9a1d-3e5f7a9b1c2d' };
    const result = createBeforeSend()(event({ event: '$create_alias', properties }));
    expect(result?.properties).toEqual(properties);
  });

  it('cleans heatmap data keyed by URL', () => {
    const result = createBeforeSend()(
      event({
        event: '$$heatmap',
        properties: {
          distinct_id: 'u_123',
          $heatmap_data: {
            'https://app.example.com/patients/42?email=a@b.co': [{ x: 1, y: 2 }],
            'https://app.example.com/patients/43': [{ x: 3, y: 4 }],
          },
        },
      }),
    );
    expect(result?.properties['$heatmap_data']).toEqual({
      'https://app.example.com/patients/:id': [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
    });
  });

  it('does not exempt identity-like keys in person properties', () => {
    const result = createBeforeSend()(
      event({ event: '$identify', $set: { token: 'a@b.co', alias: '529.982.247-25' } }),
    );
    expect(result?.$set).toEqual({ token: '[redacted:email]', alias: '[redacted:cpf]' });
  });

  it('keeps feature flag properties on every event', () => {
    const properties = {
      distinct_id: 'u_1',
      '$feature/verify-email': 'test',
      $active_feature_flags: ['verify-email'],
    };
    expect(createBeforeSend()(event({ event: 'app_opened', properties }))?.properties).toEqual(
      properties,
    );
  });

  it('does not mutate the event it receives', () => {
    const input = event();
    const copy = structuredClone(input);
    createBeforeSend()(input);
    expect(input).toEqual(copy);
  });

  it('passes null through', () => {
    expect(createBeforeSend()(null)).toBeNull();
  });

  it('skips session replay snapshots by default', () => {
    const snapshot = event({ event: '$snapshot' });
    expect(createBeforeSend()(snapshot)).toBe(snapshot);
  });

  it('skips the events you list', () => {
    const input = event({ event: '$heatmaps_data' });
    expect(createBeforeSend({ skipEvents: ['$heatmaps_data'] })(input)).toBe(input);
  });

  describe('with a catalog', () => {
    it('drops custom events that are not declared', () => {
      const onIssue = vi.fn<(issue: BeforeSendIssue) => void>();
      const hook = createBeforeSend({ catalog, onIssue });
      expect(hook(event({ event: 'legacy_click' }))).toBeNull();
      expect(onIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'unknown_event' }));
    });

    it('keeps declared events and PostHog events', () => {
      const hook = createBeforeSend({ catalog });
      expect(hook(event({ event: 'app_opened' }))).not.toBeNull();
      expect(hook(event({ event: '$autocapture' }))).not.toBeNull();
    });

    // posthog-js sends survey and product tour events without a `$` prefix.
    it.each(['survey shown', 'survey sent', 'survey dismissed', 'product tour completed'])(
      'keeps the PostHog event %j',
      (name) => {
        expect(createBeforeSend({ catalog })(event({ event: name }))).not.toBeNull();
      },
    );

    it('keeps events listed in allowEvents', () => {
      const hook = createBeforeSend({ catalog, allowEvents: ['legacy_click'] });
      expect(hook(event({ event: 'legacy_click' }))).not.toBeNull();
    });
  });

  it('reports identity values that look like personal data, and keeps them', () => {
    const onIssue = vi.fn<(issue: BeforeSendIssue) => void>();
    const result = createBeforeSend({ onIssue })(
      event({ properties: { distinct_id: 'maria@example.com' } }),
    );
    expect(result?.properties['distinct_id']).toBe('maria@example.com');
    expect(onIssue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'identity_looks_like_pii', event: '$pageview' }),
    );
  });

  it('drops the event when scrubbing fails (fail closed)', () => {
    const onIssue = vi.fn<(issue: BeforeSendIssue) => void>();
    const hook = createBeforeSend({
      onIssue,
      scrub: {
        detectors: [
          {
            name: 'buggy',
            pattern: /./g,
            validate: () => {
              throw new Error('detector bug');
            },
          },
        ],
      },
    });
    expect(hook(event())).toBeNull();
    expect(onIssue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'scrub_failed', message: 'detector bug' }),
    );
  });

  it('reports non-Error failures', () => {
    const onIssue = vi.fn<(issue: BeforeSendIssue) => void>();
    const hook = createBeforeSend({
      onIssue,
      scrub: {
        detectors: [
          {
            name: 'buggy',
            pattern: /./g,
            validate: () => {
              // eslint-disable-next-line @typescript-eslint/only-throw-error
              throw 'boom';
            },
          },
        ],
      },
    });
    expect(hook(event())).toBeNull();
    expect(onIssue).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unknown error' }));
  });

  it('never throws, even if onIssue throws', () => {
    const hook = createBeforeSend({
      catalog,
      onIssue: () => {
        throw new Error('reporter bug');
      },
    });
    expect(() => hook(event({ event: 'legacy_click' }))).not.toThrow();
  });
});
