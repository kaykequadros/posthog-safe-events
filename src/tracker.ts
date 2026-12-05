import { getEventSchema } from './catalog.js';
import type { EventCatalog, EventInput, EventName } from './catalog.js';
import { scrubProperties } from './scrub/scrub.js';
import type { ScrubOptions } from './scrub/scrub.js';

/** Sends one event. Wrap your PostHog client here; see the README for browser and server examples. */
export type SendFn = (event: string, properties: Record<string, unknown>) => void;

export type TrackIssueKind =
  'unknown_event' | 'invalid_properties' | 'scrub_failed' | 'send_failed' | 'property_removed';

/**
 * Something that stopped an event from being sent. Validation issues carry
 * property paths and error codes only, never the rejected values.
 */
export interface TrackIssue {
  readonly kind: TrackIssueKind;
  readonly event: string;
  readonly message: string;
}

export type TrackResult =
  | { readonly sent: true; readonly properties: Record<string, unknown> }
  | { readonly sent: false; readonly issue: TrackIssue };

export interface TrackerOptions<C extends EventCatalog> {
  readonly catalog: C;
  readonly send: SendFn;
  /**
   * What to do with an unknown event or invalid properties.
   *
   * - `'drop'` (default): skip the event and call `onIssue`.
   * - `'throw'`: throw a {@link TrackError}. Use it in development and tests.
   *
   * Failures while scrubbing or inside `send` never throw, in either mode.
   */
  readonly onInvalid?: 'drop' | 'throw';
  /**
   * Called for every dropped event, and for declared properties the scrubber
   * removed from an event that was still sent (`property_removed`). Defaults to
   * `console.warn`.
   */
  readonly onIssue?: (issue: TrackIssue) => void;
  /** Scrubbing applied after validation. Pass `false` to turn it off. */
  readonly scrub?: ScrubOptions | false;
}

export interface Tracker<C extends EventCatalog> {
  /** Validates, scrubs and sends one event from the catalog. */
  track<E extends EventName<C>>(event: E, properties: EventInput<C, E>): TrackResult;
}

/** Thrown in `onInvalid: 'throw'` mode. */
export class TrackError extends Error {
  override readonly name = 'TrackError';
  readonly issue: TrackIssue;

  constructor(issue: TrackIssue) {
    super(issue.message);
    this.issue = issue;
  }
}

// Field names are kept; anything else in a path (record keys such as an email)
// could be data, so it is masked.
const formatSegment = (segment: PropertyKey): string =>
  typeof segment === 'number' || /^[A-Za-z_$][\w$]*$/.test(String(segment)) ? String(segment) : '*';

const formatPath = (path: readonly PropertyKey[]): string =>
  path.length === 0 ? '(root)' : path.map(formatSegment).join('.');

const warn = (issue: TrackIssue): void => {
  console.warn(`[posthog-safe-events] ${issue.kind} for "${issue.event}": ${issue.message}`);
};

/**
 * Creates a tracker that only sends events declared in `catalog`, with
 * properties validated against their schema and scrubbed of personal data.
 *
 * @example
 * const tracker = createTracker({
 *   catalog,
 *   send: (event, properties) => posthog.capture(event, properties),
 * });
 * tracker.track('signup_completed', { method: 'email' });
 */
export function createTracker<const C extends EventCatalog>(
  options: TrackerOptions<C>,
): Tracker<C> {
  const { catalog, send, onInvalid = 'drop', onIssue = warn, scrub = {} } = options;

  // Reporting must never turn into an exception in the caller's code path.
  const report = (issue: TrackIssue): TrackResult => {
    try {
      onIssue(issue);
    } catch {
      // Ignored on purpose.
    }
    return { sent: false, issue };
  };

  const reject = (issue: TrackIssue): TrackResult => {
    if (onInvalid === 'throw') throw new TrackError(issue);
    return report(issue);
  };

  const describe = (error: unknown): string =>
    error instanceof Error ? error.message : 'Unknown error';

  // Event properties come from the app, not the SDK, so no key is exempt as identity.
  const scrubOptions: ScrubOptions | false =
    scrub === false ? false : { identityKeys: [], ...scrub };

  return {
    track(event, properties) {
      // Callers without type checking (plain JS, `any`) can still pass anything.
      const name: string = event;
      const schema = getEventSchema(catalog, name);
      if (schema === undefined) {
        return reject({
          kind: 'unknown_event',
          event: name,
          message: 'Event is not declared in the catalog.',
        });
      }

      const parsed = schema.safeParse(properties);
      if (!parsed.success) {
        // Report paths and codes only: Zod messages can echo the rejected values.
        const details = parsed.error.issues
          .map((issue) => `${formatPath(issue.path)}: ${issue.code}`)
          .join('; ');
        return reject({ kind: 'invalid_properties', event: name, message: details });
      }

      let outgoing: Record<string, unknown>;
      try {
        outgoing =
          scrubOptions === false ? parsed.data : scrubProperties(parsed.data, scrubOptions);
      } catch (error) {
        // Fail closed: an event that could not be scrubbed is not sent.
        return report({ kind: 'scrub_failed', event: name, message: describe(error) });
      }

      const removed = Object.keys(parsed.data).filter((key) => !Object.hasOwn(outgoing, key));
      if (removed.length > 0) {
        report({
          kind: 'property_removed',
          event: name,
          message: `Scrubbing removed or renamed: ${removed.map(formatSegment).join(', ')}.`,
        });
      }

      try {
        send(name, outgoing);
      } catch (error) {
        return report({ kind: 'send_failed', event: name, message: describe(error) });
      }
      return { sent: true, properties: outgoing };
    },
  };
}
