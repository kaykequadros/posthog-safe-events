import type { ESLint, Linter } from 'eslint';
import { noRawCapture } from './no-raw-capture.js';

export type { NoRawCaptureOptions } from './no-raw-capture.js';

const rules = { 'no-raw-capture': noRawCapture };

interface Plugin extends ESLint.Plugin {
  readonly configs: { readonly recommended: Linter.Config };
}

/**
 * ESLint plugin (flat config).
 *
 * @example
 * // eslint.config.js
 * import posthogSafeEvents from 'posthog-safe-events/eslint';
 * export default [posthogSafeEvents.configs.recommended];
 */
const plugin: Plugin = {
  meta: { name: 'posthog-safe-events', version: '0.1.0' },
  rules,
  configs: {
    recommended: {
      name: 'posthog-safe-events/recommended',
      plugins: {},
      rules: { 'posthog-safe-events/no-raw-capture': 'error' },
    },
  },
};

// The config refers to the plugin itself, so it is wired after creation.
plugin.configs.recommended.plugins = { 'posthog-safe-events': plugin };

export default plugin;
