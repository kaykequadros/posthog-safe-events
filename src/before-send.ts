import { getEventSchema } from './catalog.js';
import type { EventCatalog } from './catalog.js';
import { scrubProperties } from './scrub/scrub.js';
import type { ScrubOptions } from './scrub/scrub.js';

/**
 * The parts of posthog-js's `CaptureResult` this hook reads. Declared here so
 * the package has no runtime dependency on posthog-js.
 */
export interface CaptureResultLike {
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
}

export type BeforeSendIssueKind = 'unknown_event' | 'scrub_failed' | 'identity_looks_like_pii';

export interface BeforeSendIssue {
  readonly kind: BeforeSendIssueKind;
  readonly event: string;
  readonly message: string;
}

export interface BeforeSendOptions {
  /**
   * When given, custom events that are not in the catalog are dropped.
   * PostHog's own events (see {@link isPostHogInternalEvent}) always pass, scrubbed.
   */
  readonly catalog?: EventCatalog;
  /** Extra event names that pass the catalog check, for example from another SDK. */
  readonly allowEvents?: readonly string[];
  /** Scrubbing applied to `properties`, `$set` and `$set_once`. Identity issues go to `onIssue`. */
  readonly scrub?: Omit<ScrubOptions, 'onIdentityPii'>;
  /**
   * Events passed through untouched. Defaults to `['$snapshot']`: session
   * replay payloads are large and are masked by PostHog's own replay settings.
   */
  readonly skipEvents?: readonly string[];
  /** Called when an event is dropped or an identity value looks like personal data. */
  readonly onIssue?: (issue: BeforeSendIssue) => void;
}

const DEFAULT_SKIP_EVENTS: readonly string[] = ['$snapshot'];

/**
 * Returns true for events posthog-js sends on its own: names starting with `$`,
 * and the survey and product tour events, which have plain names such as
 * `survey shown`.
 */
export function isPostHogInternalEvent(name: string): boolean {
  return name.startsWith('$') || name.startsWith('survey ') || name.startsWith('product tour ');
}

/**
 * Builds a posthog-js `before_send` hook that scrubs every event, including
 * autocapture, pageviews and person properties set by `identify`.
 *
 * The hook never throws. If scrubbing fails, the event is dropped (fail closed):
 * losing one event is better than leaking personal data.
 *
 * @example
 * posthog.init(token, { before_send: createBeforeSend({ catalog }) });
 */
export function createBeforeSend(
  options: BeforeSendOptions = {},
): <T extends CaptureResultLike>(captureResult: T | null) => T | null {
  const { catalog, onIssue, skipEvents = DEFAULT_SKIP_EVENTS, allowEvents = [] } = options;
  const skip = new Set(skipEvents);
  const allowed = new Set(allowEvents);

  // Reporting must never break the hook, even if the caller's callback throws.
  const report = (issue: BeforeSendIssue): void => {
    try {
      onIssue?.(issue);
    } catch {
      // Ignored on purpose.
    }
  };

  return <T extends CaptureResultLike>(captureResult: T | null): T | null => {
    if (captureResult === null) return null;
    const { event } = captureResult;
    if (skip.has(event)) return captureResult;

    if (
      catalog !== undefined &&
      !isPostHogInternalEvent(event) &&
      !allowed.has(event) &&
      getEventSchema(catalog, event) === undefined
    ) {
      report({ kind: 'unknown_event', event, message: 'Event is not declared in the catalog.' });
      return null;
    }

    const scrubOptions: ScrubOptions = {
      ...options.scrub,
      onIdentityPii: (key, detectorNames) => {
        report({
          kind: 'identity_looks_like_pii',
          event,
          message: `"${key}" looks like ${detectorNames.join(', ')}. It was kept so identity is not broken; send an opaque ID instead.`,
        });
      },
    };

    try {
      const result: T = {
        ...captureResult,
        properties: scrubProperties(captureResult.properties, scrubOptions),
      };
      // Person properties are the app's data: no key in them is exempt as identity.
      const personOptions: ScrubOptions = { ...scrubOptions, identityKeys: [] };
      if (captureResult.$set !== undefined) {
        result.$set = scrubProperties(captureResult.$set, personOptions);
      }
      if (captureResult.$set_once !== undefined) {
        result.$set_once = scrubProperties(captureResult.$set_once, personOptions);
      }
      return result;
    } catch (error) {
      report({
        kind: 'scrub_failed',
        event,
        message: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  };
}
