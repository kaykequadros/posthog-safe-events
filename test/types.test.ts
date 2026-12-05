import { describe, expectTypeOf, it } from 'vitest';
import { createTracker } from '../src/index.js';
import type { EventInput, EventName, TrackResult } from '../src/index.js';
import { catalog } from './fixtures.js';

// These checks run in `npm run typecheck`. At runtime the calls below are no-ops.
describe('types', () => {
  const tracker = createTracker({ catalog, send: () => undefined, onIssue: () => undefined });

  it('derives event names from the catalog', () => {
    expectTypeOf<EventName<typeof catalog>>().toEqualTypeOf<
      'signup_completed' | 'report_generated' | 'note_saved' | 'app_opened'
    >();
  });

  it('derives properties from each schema', () => {
    expectTypeOf<EventInput<typeof catalog, 'report_generated'>>().toEqualTypeOf<{
      report_type: 'monthly' | 'yearly';
      pages: number;
    }>();
  });

  it('accepts valid calls', () => {
    expectTypeOf(tracker.track('app_opened', {})).toEqualTypeOf<TrackResult>();
    tracker.track('signup_completed', { method: 'google' });
  });

  it('rejects typos, wrong values and undeclared properties', () => {
    // @ts-expect-error: typo in the event name
    tracker.track('signup_complete', { method: 'google' });
    // @ts-expect-error: value outside the enum
    tracker.track('signup_completed', { method: 'facebook' });
    // @ts-expect-error: missing required property
    tracker.track('report_generated', { report_type: 'monthly' });
    // @ts-expect-error: undeclared property
    tracker.track('app_opened', { email: 'a@b.co' });
  });
});
