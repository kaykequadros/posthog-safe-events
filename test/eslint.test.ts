import { readFileSync } from 'node:fs';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import plugin from '../src/eslint/index.js';
import { noRawCapture } from '../src/eslint/no-raw-capture.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

const error = { messageId: 'rawCapture' };

ruleTester.run('no-raw-capture', noRawCapture, {
  valid: [
    "tracker.track('app_opened', {})",
    "posthog.identify('u_1')",
    "posthog.captureException(new Error('x'))",
    "analytics.capture('x')",
    "posthog[method]('x')",
    'const { identify } = posthog',
    'const { capture } = somethingElse',
    'const [capture] = posthog',
    "capture('x')",
    'let capture',
    "window.analytics.capture('x')",
    "this.capture('x')",
    "getClient().capture('x')",
    {
      code: "posthog.capture('x')",
      options: [{ clientNames: ['ph'] }],
    },
  ],
  invalid: [
    { code: "posthog.capture('signup', { email })", errors: [error] },
    { code: "posthog?.capture('signup')", errors: [error] },
    { code: "posthog['capture']('signup')", errors: [error] },
    { code: "window.posthog.capture('signup')", errors: [error] },
    { code: "usePostHog().capture('signup')", errors: [error] },
    { code: 'const { capture } = posthog', errors: [error] },
    { code: 'const { capture: send } = usePostHog()', errors: [error] },
    { code: 'let capture; ({ capture } = posthog)', errors: [error] },
    { code: 'const capture = posthog.capture', errors: [error] },
    { code: 'items.forEach(posthog.capture)', errors: [error] },
    { code: "posthog.capture.call(posthog, 'x')", errors: [error] },
    {
      code: "client.captureImmediate({ event: 'x' })",
      options: [{ clientNames: ['client'] }],
      errors: [error],
    },
    { code: "const ph = usePostHog(); ph.capture('x')", errors: [error] },
    { code: "const ph = posthog; ph.capture('x')", errors: [error] },
    { code: "ph.capture('x')", options: [{ clientNames: ['ph'] }], errors: [error] },
    {
      code: "useAnalytics().capture('x')",
      options: [{ clientFactories: ['useAnalytics'] }],
      errors: [error],
    },
  ],
});

// TypeScript syntax, parsed the way typescript-eslint users parse it.
new RuleTester({ languageOptions: { parser: tseslint.parser } }).run(
  'no-raw-capture (TypeScript)',
  noRawCapture,
  {
    valid: ["tracker.track('app_opened', {} as const)"],
    invalid: [
      { code: "posthog!.capture('x')", errors: [error] },
      { code: "(posthog as any).capture('x')", errors: [error] },
      { code: "(posthog satisfies object as typeof posthog).capture('x')", errors: [error] },
      { code: "(<any>posthog).capture('x')", errors: [error] },
    ],
  },
);

describe('eslint plugin', () => {
  it('exposes the rule and a recommended config that enables it', () => {
    expect(plugin.rules?.['no-raw-capture']).toBe(noRawCapture);
    expect(plugin.configs.recommended.rules).toEqual({
      'posthog-safe-events/no-raw-capture': 'error',
    });
    expect(plugin.configs.recommended.plugins?.['posthog-safe-events']).toBe(plugin);
  });

  it('reports the same version as package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string;
    };
    expect(plugin.meta?.version).toBe(pkg.version);
  });
});
