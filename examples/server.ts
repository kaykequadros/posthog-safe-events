// Server setup with posthog-node. The distinct ID comes from your session,
// so the tracker is created per request (it is a few closures, cheap to build).
import { PostHog } from 'posthog-node';
import { createTracker } from 'posthog-safe-events';
import { catalog } from './catalog.js';

const client = new PostHog('<ph_project_token>', { host: 'https://us.i.posthog.com' });

export function trackerFor(distinctId: string) {
  return createTracker({
    catalog,
    send: (event, properties) => {
      client.capture({ distinctId, event, properties });
    },
  });
}

trackerFor('user_123').track('report_generated', { report_type: 'monthly', pages: 4 });

await client.shutdown();
