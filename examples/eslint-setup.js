// Flat config for an app that uses posthog-safe-events.
import posthogSafeEvents from 'posthog-safe-events/eslint';

export default [
  posthogSafeEvents.configs.recommended,
  {
    // Optional: other names your codebase uses for the client.
    rules: {
      'posthog-safe-events/no-raw-capture': [
        'error',
        { clientNames: ['posthog', 'analytics'], clientFactories: ['usePostHog'] },
      ],
    },
  },
];
