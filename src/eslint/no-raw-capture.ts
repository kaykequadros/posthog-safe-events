import type { Rule } from 'eslint';
import type { Expression, ObjectPattern, Pattern, PrivateIdentifier, Super } from 'estree';

export interface NoRawCaptureOptions {
  /** Identifiers that hold a PostHog client. Defaults to `['posthog']`. */
  readonly clientNames?: readonly string[];
  /** Hooks or factories that return a PostHog client. Defaults to `['usePostHog']`. */
  readonly clientFactories?: readonly string[];
}

const DEFAULT_CLIENT_NAMES = ['posthog'];
const DEFAULT_CLIENT_FACTORIES = ['usePostHog'];
/** `capture` in posthog-js and posthog-node, `captureImmediate` in posthog-node. */
const CAPTURE_METHODS: ReadonlySet<string> = new Set(['capture', 'captureImmediate']);
/** TypeScript wrappers that do not change the value: `posthog!`, `posthog as X`. */
const TRANSPARENT_WRAPPERS: ReadonlySet<string> = new Set([
  'TSNonNullExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type AnyNode = Expression | Super | Pattern | PrivateIdentifier;

function unwrap(node: AnyNode): AnyNode {
  let current: AnyNode = node;
  // typescript-eslint adds node types that plain ESTree typings do not know.
  while (TRANSPARENT_WRAPPERS.has(current.type)) {
    current = (current as unknown as { expression: AnyNode }).expression;
  }
  return current;
}

function propertyName(node: AnyNode, computed: boolean): string | undefined {
  if (!computed && node.type === 'Identifier') return node.name;
  if (computed && node.type === 'Literal' && typeof node.value === 'string') return node.value;
  return undefined;
}

/**
 * Reports direct use of `capture` on a PostHog client, so every event goes
 * through the typed tracker.
 *
 * It sees calls (`posthog.capture(...)`, `posthog?.capture(...)`,
 * `posthog['capture'](...)`, `posthog!.capture(...)`), references such as
 * `items.forEach(posthog.capture)` or `posthog.capture.call(...)`, destructuring
 * (`const { capture } = posthog`), clients from factories
 * (`usePostHog().capture(...)`) and variables assigned from them in the same file
 * (`const ph = usePostHog(); ph.capture(...)`).
 *
 * It is a syntactic check: a client passed in as a parameter under another name
 * is not seen. List such names in `clientNames`, and turn the rule off in the
 * one file that wraps the client.
 */
export const noRawCapture: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow direct PostHog `capture` calls; send events through the typed tracker.',
      recommended: true,
    },
    schema: [
      {
        type: 'object',
        properties: {
          clientNames: { type: 'array', items: { type: 'string' }, uniqueItems: true },
          clientFactories: { type: 'array', items: { type: 'string' }, uniqueItems: true },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      rawCapture:
        'Do not call `capture` on the PostHog client directly. Use the tracker from your event catalog.',
    },
  },
  create(context) {
    const options = (context.options[0] ?? {}) as NoRawCaptureOptions;
    // Grows as the file declares variables that hold a client.
    const clientNames = new Set(options.clientNames ?? DEFAULT_CLIENT_NAMES);
    const clientFactories = new Set(options.clientFactories ?? DEFAULT_CLIENT_FACTORIES);

    const isClient = (raw: AnyNode): boolean => {
      const node = unwrap(raw);
      if (node.type === 'Identifier') return clientNames.has(node.name);
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
        return clientFactories.has(node.callee.name);
      }
      if (node.type === 'MemberExpression') {
        // window.posthog.capture(...)
        const name = propertyName(node.property, node.computed);
        return name !== undefined && clientNames.has(name);
      }
      return false;
    };

    const reportDestructuredCapture = (pattern: ObjectPattern): void => {
      for (const property of pattern.properties) {
        if (property.type !== 'Property') continue;
        const name = propertyName(property.key, property.computed);
        if (name !== undefined && CAPTURE_METHODS.has(name)) {
          context.report({ node: property, messageId: 'rawCapture' });
        }
      }
    };

    return {
      MemberExpression(node) {
        const name = propertyName(node.property, node.computed);
        if (name !== undefined && CAPTURE_METHODS.has(name) && isClient(node.object)) {
          context.report({ node, messageId: 'rawCapture' });
        }
      },
      VariableDeclarator(node) {
        if (node.init === null || node.init === undefined || !isClient(node.init)) return;
        if (node.id.type === 'Identifier') clientNames.add(node.id.name);
        if (node.id.type === 'ObjectPattern') reportDestructuredCapture(node.id);
      },
      AssignmentExpression(node) {
        if (node.left.type === 'ObjectPattern' && isClient(node.right)) {
          reportDestructuredCapture(node.left);
        }
      },
    };
  },
};
