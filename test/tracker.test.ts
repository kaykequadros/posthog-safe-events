import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { TrackError, createTracker, defineCatalog } from '../src/index.js';
import type { SendFn, TrackIssue } from '../src/index.js';
import { catalog } from './fixtures.js';

function setup(options: { onInvalid?: 'drop' | 'throw'; send?: SendFn; scrub?: false } = {}) {
  const send = vi.fn<SendFn>(options.send);
  const onIssue = vi.fn<(issue: TrackIssue) => void>();
  const tracker = createTracker({
    catalog,
    send,
    onIssue,
    ...(options.onInvalid === undefined ? {} : { onInvalid: options.onInvalid }),
    ...(options.scrub === undefined ? {} : { scrub: options.scrub }),
  });
  return { tracker, send, onIssue };
}

describe('createTracker', () => {
  it('sends a valid event', () => {
    const { tracker, send } = setup();
    const result = tracker.track('report_generated', { report_type: 'monthly', pages: 3 });
    expect(result).toEqual({ sent: true, properties: { report_type: 'monthly', pages: 3 } });
    expect(send).toHaveBeenCalledExactlyOnceWith('report_generated', {
      report_type: 'monthly',
      pages: 3,
    });
  });

  it('scrubs after validation', () => {
    const { tracker, send } = setup();
    tracker.track('signup_completed', {
      method: 'email',
      referrer_url: 'https://partner.example.com/landing?email=a@b.co',
    });
    expect(send).toHaveBeenCalledWith('signup_completed', {
      method: 'email',
      referrer_url: 'https://partner.example.com/landing',
    });
  });

  it('does not exempt identity-like keys in event properties', () => {
    const send = vi.fn<SendFn>();
    const linked = defineCatalog({ session_linked: z.object({ token: z.string() }) });
    createTracker({ catalog: linked, send }).track('session_linked', { token: 'a@b.co' });
    expect(send).toHaveBeenCalledWith('session_linked', { token: '[redacted:email]' });
  });

  it('reports declared properties the scrubber removed, and still sends', () => {
    const onIssue = vi.fn<(issue: TrackIssue) => void>();
    const send = vi.fn<SendFn>();
    const contact = defineCatalog({
      contact_saved: z.object({ email: z.string(), plan: z.string() }),
    });
    const result = createTracker({ catalog: contact, send, onIssue }).track('contact_saved', {
      email: 'a@b.co',
      plan: 'pro',
    });
    expect(result).toEqual({ sent: true, properties: { plan: 'pro' } });
    const issue = onIssue.mock.calls[0]?.[0];
    expect(issue?.kind).toBe('property_removed');
    expect(issue?.message).toContain('email');
  });

  it('masks record keys in validation messages', () => {
    const onIssue = vi.fn<(issue: TrackIssue) => void>();
    const votes = defineCatalog({
      votes_cast: z.object({ votes: z.record(z.string(), z.number()) }),
    });
    createTracker({ catalog: votes, send: vi.fn(), onIssue }).track('votes_cast', {
      votes: { 'maria@example.com': 'yes' as unknown as number },
    });
    expect(onIssue.mock.calls[0]?.[0].message).toBe('votes.*: invalid_type');
  });

  it('can skip scrubbing', () => {
    const { tracker, send } = setup({ scrub: false });
    tracker.track('note_saved', { note: 'a@b.co' });
    expect(send).toHaveBeenCalledWith('note_saved', { note: 'a@b.co' });
  });

  it('drops unknown events and reports them', () => {
    const { tracker, send, onIssue } = setup();
    // @ts-expect-error: not in the catalog
    const result = tracker.track('made_up_event', {});
    expect(result.sent).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(onIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'unknown_event' }));
  });

  it('drops invalid properties without echoing their values', () => {
    const { tracker, send, onIssue } = setup();
    // @ts-expect-error: undeclared property
    tracker.track('app_opened', { email: 'secret@example.com' });
    expect(send).not.toHaveBeenCalled();
    const issue = onIssue.mock.calls[0]?.[0];
    expect(issue?.kind).toBe('invalid_properties');
    expect(issue?.message).not.toContain('secret@example.com');
  });

  it('throws in throw mode', () => {
    const { tracker } = setup({ onInvalid: 'throw' });
    // @ts-expect-error: wrong type
    expect(() => tracker.track('report_generated', { report_type: 'daily', pages: 1 })).toThrow(
      TrackError,
    );
  });

  it('exposes the issue on TrackError', () => {
    const { tracker } = setup({ onInvalid: 'throw' });
    try {
      // @ts-expect-error: not in the catalog
      tracker.track('nope', {});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(TrackError);
      expect((error as TrackError).issue.kind).toBe('unknown_event');
      expect((error as TrackError).name).toBe('TrackError');
    }
  });

  it('never throws when send fails, even in throw mode', () => {
    const { tracker, onIssue } = setup({
      onInvalid: 'throw',
      send: () => {
        throw new Error('network down');
      },
    });
    const result = tracker.track('app_opened', {});
    expect(result).toEqual({
      sent: false,
      issue: { kind: 'send_failed', event: 'app_opened', message: 'network down' },
    });
    expect(onIssue).toHaveBeenCalledOnce();
  });

  it('reports non-Error throws', () => {
    const { tracker, onIssue } = setup({
      send: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw 'boom';
      },
    });
    tracker.track('app_opened', {});
    expect(onIssue).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unknown error' }));
  });

  it('does not send when scrubbing fails (fail closed)', () => {
    const send = vi.fn<SendFn>();
    const onIssue = vi.fn<(issue: TrackIssue) => void>();
    const tracker = createTracker({
      catalog,
      send,
      onIssue,
      scrub: {
        detectors: [
          {
            name: 'buggy',
            pattern: /a/g,
            validate: () => {
              throw new Error('detector bug');
            },
          },
        ],
      },
    });
    const result = tracker.track('note_saved', { note: 'a' });
    expect(result.sent).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(onIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'scrub_failed' }));
  });

  it('survives an onIssue callback that throws', () => {
    const tracker = createTracker({
      catalog,
      send: vi.fn(),
      onIssue: () => {
        throw new Error('reporter bug');
      },
    });
    // @ts-expect-error: not in the catalog
    expect(() => tracker.track('nope', {})).not.toThrow();
  });

  it('warns on the console by default', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tracker = createTracker({ catalog, send: vi.fn() });
    // @ts-expect-error: not in the catalog
    tracker.track('nope', {});
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown_event'));
    warn.mockRestore();
  });
});
