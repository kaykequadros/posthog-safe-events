// Browser setup with posthog-js.
import { posthog } from 'posthog-js';
import { createBeforeSend, createTracker } from 'posthog-safe-events';
import { catalog } from './catalog.js';

const isDev = process.env['NODE_ENV'] !== 'production';

posthog.init('<ph_project_token>', {
  api_host: 'https://us.i.posthog.com',
  // Second line of defence: scrubs autocapture, pageviews and identify calls,
  // and drops custom events that are not in the catalog.
  before_send: createBeforeSend({ catalog }),
});

// This wrapper is the only place allowed to call capture directly.
function send(event: string, properties: Record<string, unknown>): void {
  // eslint-disable-next-line posthog-safe-events/no-raw-capture
  posthog.capture(event, properties);
}

export const tracker = createTracker({
  catalog,
  send,
  onInvalid: isDev ? 'throw' : 'drop',
});

tracker.track('signup_completed', { method: 'google' });
