import { defaultDetectors, detectPii, redactString } from './detectors.js';
import type { Detector } from './detectors.js';
import { isUrlLike, sanitizeUrl } from './url.js';

/**
 * Keys PostHog uses to tie events to people, sessions and groups. Their values
 * are never rewritten: masking them would merge every user into one ID and
 * silently break funnels, retention and session replay.
 */
export const DEFAULT_IDENTITY_KEYS: readonly string[] = [
  'distinct_id',
  '$distinct_id',
  '$anon_distinct_id',
  '$device_id',
  '$user_id',
  '$session_id',
  '$window_id',
  '$groups',
  '$group_0',
  '$group_1',
  '$group_2',
  '$group_3',
  '$group_4',
  '$group_type',
  '$group_key',
  '$insert_id',
  'alias',
  'token',
  'uuid',
];

/**
 * Keys whose values are dropped. A key matches when, lower-cased and with
 * separators removed, it equals one of these words or ends with one of the
 * suffixes (so `user_email` and `contactPhone` match, `plan_name` does not).
 */
export const DEFAULT_SENSITIVE_KEYS = {
  exact: [
    'name',
    'firstname',
    'lastname',
    'fullname',
    'surname',
    'address',
    'street',
    'dob',
    'authorization',
    'cookie',
  ],
  suffixes: [
    'email',
    'phone',
    'password',
    'passwd',
    'secret',
    'cpf',
    'cnpj',
    'ssn',
    'apikey',
    'accesstoken',
    'refreshtoken',
    'cardnumber',
    'cvv',
    'birthdate',
  ],
} as const;

export interface SensitiveKeys {
  readonly exact: readonly string[];
  readonly suffixes: readonly string[];
}

export interface ScrubOptions {
  /** Detectors run on every string value. Defaults to email, CPF, CNPJ and card numbers. */
  readonly detectors?: readonly Detector[];
  /** Keys whose values are dropped. Defaults to {@link DEFAULT_SENSITIVE_KEYS}. */
  readonly sensitiveKeys?: SensitiveKeys;
  /**
   * Top-level keys never rewritten. Defaults to {@link DEFAULT_IDENTITY_KEYS}.
   * Pass `[]` for data that does not come from the SDK, such as your own event
   * properties or person properties.
   */
  readonly identityKeys?: readonly string[];
  /** Strip query strings and ID-like path segments from URL-like strings. Defaults to `true`. */
  readonly sanitizeUrls?: boolean;
  /** Objects nested more than this many levels below the top become `[truncated]`. Defaults to 8. */
  readonly maxDepth?: number;
  /** Called when an identity key's value looks like personal data. The value is kept. */
  readonly onIdentityPii?: (key: string, detectorNames: readonly string[]) => void;
}

export const TRUNCATED = '[truncated]';
export const CIRCULAR = '[circular]';

interface ResolvedOptions {
  readonly detectors: readonly Detector[];
  readonly exactKeys: ReadonlySet<string>;
  readonly keySuffixes: readonly string[];
  readonly identityKeys: ReadonlySet<string>;
  readonly sanitizeUrls: boolean;
  readonly maxDepth: number;
  readonly onIdentityPii: ((key: string, detectorNames: readonly string[]) => void) | undefined;
}

const REDACTION_MARKER = /\[redacted:[^\]]*\]/g;

const normalizeKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, '');

function resolve(options: ScrubOptions): ResolvedOptions {
  const sensitive = options.sensitiveKeys ?? DEFAULT_SENSITIVE_KEYS;
  return {
    detectors: options.detectors ?? defaultDetectors,
    exactKeys: new Set(sensitive.exact.map(normalizeKey)),
    keySuffixes: sensitive.suffixes.map(normalizeKey),
    identityKeys: new Set(options.identityKeys ?? DEFAULT_IDENTITY_KEYS),
    sanitizeUrls: options.sanitizeUrls ?? true,
    maxDepth: options.maxDepth ?? 8,
    onIdentityPii: options.onIdentityPii,
  };
}

/**
 * Top-level keys that hold person or group properties. Their keys are checked
 * like any other. Every other `$` key belongs to the SDK (heatmaps, web vitals,
 * feature flags), so its nested keys are scrubbed as strings but never dropped.
 */
const PERSON_PROPERTY_KEYS: ReadonlySet<string> = new Set(['$set', '$set_once', '$group_set']);

function isSensitiveKey(key: string, options: ResolvedOptions): boolean {
  // `$` keys belong to PostHog: `$feature/verify-email` is a feature flag, not an email.
  if (key.startsWith('$')) return false;
  // A key already redacted (`[redacted:email]`) holds no personal data any more;
  // without this, a second pass would drop it because it ends with "email".
  const normalized = normalizeKey(key.replace(REDACTION_MARKER, ''));
  return (
    options.exactKeys.has(normalized) ||
    options.keySuffixes.some((suffix) => normalized.endsWith(suffix))
  );
}

/** Booleans and null say nothing about a person (`has_phone: true`), so they are kept. */
const isHarmless = (value: unknown): boolean => typeof value === 'boolean' || value === null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const hasToJSON = (value: object): boolean =>
  typeof (value as { toJSON?: unknown }).toJSON === 'function';

/** What `JSON.stringify` would send for an object: its `toJSON()`, or its own fields. */
function toSerializable(value: object): unknown {
  const toJSON: unknown = (value as { toJSON?: unknown }).toJSON;
  if (typeof toJSON === 'function') {
    const json: unknown = toJSON.call(value);
    return json === value ? { ...value } : json;
  }
  return { ...value };
}

function safeStringify(value: unknown): string {
  try {
    // JSON.stringify returns undefined for undefined and functions, despite its type.
    const json = JSON.stringify(value) as string | undefined;
    return json ?? '';
  } catch {
    return '';
  }
}

// URLs inside longer strings, and href attributes in autocapture's `$elements_chain`.
const EMBEDDED_URL = /https?:\/\/[^\s"'<>`]+/gi;
const HREF_ATTRIBUTE = /(href=")([^"]*)(")/gi;

function scrubString(value: string, options: ResolvedOptions): string {
  let result = value;
  if (options.sanitizeUrls) {
    result = isUrlLike(value)
      ? sanitizeUrl(value)
      : value
          .replace(HREF_ATTRIBUTE, (_match, open: string, url: string, close: string) =>
            [open, sanitizeUrl(url), close].join(''),
          )
          .replace(EMBEDDED_URL, (url) => sanitizeUrl(url));
  }
  return redactString(result, options.detectors);
}

function scrubValue(
  value: unknown,
  options: ResolvedOptions,
  depth: number,
  seen: WeakSet<object>,
  checkKeys: boolean,
): unknown {
  if (typeof value === 'string') return scrubString(value, options);
  // Functions and symbols are not serialised, so they are not sent.
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (typeof value !== 'object' || value === null) return value;
  if (depth >= options.maxDepth) return TRUNCATED;
  if (seen.has(value)) return CIRCULAR;

  seen.add(value);
  let result: unknown;
  if (Array.isArray(value)) {
    result = value.map((item: unknown) => scrubValue(item, options, depth + 1, seen, checkKeys));
  } else if (isPlainObject(value) && !hasToJSON(value)) {
    result = scrubRecord(value, options, depth + 1, seen, checkKeys);
  } else {
    // Dates, URLs, class instances and objects with toJSON: scrub what the SDK would serialise.
    result = scrubValue(toSerializable(value), options, depth + 1, seen, checkKeys);
  }
  seen.delete(value);
  return result;
}

function scrubRecord(
  record: Record<string, unknown>,
  options: ResolvedOptions,
  depth: number,
  seen: WeakSet<object>,
  checkKeys: boolean,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const isTopLevel = depth === 0;
  for (const [key, value] of Object.entries(record)) {
    // Identity keys only exist at the top level of an event; a nested `token`
    // is ordinary data and gets the ordinary treatment.
    if (isTopLevel && options.identityKeys.has(key)) {
      if (options.onIdentityPii !== undefined) {
        const text = typeof value === 'string' ? value : safeStringify(value);
        const found = detectPii(text, options.detectors);
        if (found.length > 0) options.onIdentityPii(key, found);
      }
      defineOwn(result, key, value);
      continue;
    }
    if (checkKeys && isSensitiveKey(key, options) && !isHarmless(value)) continue;

    const childCheckKeys =
      checkKeys && !(isTopLevel && key.startsWith('$') && !PERSON_PROPERTY_KEYS.has(key));
    const safeValue = scrubValue(value, options, depth, seen, childCheckKeys);
    if (safeValue === undefined) continue;
    // Keys can carry data too: PostHog keys heatmap data by page URL.
    const safeKey = scrubString(key, options);
    defineOwn(
      result,
      safeKey,
      Object.hasOwn(result, safeKey) ? mergeCollision(result[safeKey], safeValue) : safeValue,
    );
  }
  return result;
}

/** Two keys that scrub to the same key: arrays are concatenated, otherwise the first value wins. */
function mergeCollision(existing: unknown, incoming: unknown): unknown {
  return Array.isArray(existing) && Array.isArray(incoming)
    ? [...(existing as unknown[]), ...(incoming as unknown[])]
    : existing;
}

/** Sets an own property, so keys such as `__proto__` cannot change the prototype. */
function defineOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * Returns a copy of `properties` with personal data removed:
 *
 * - values under sensitive keys (`email`, `phone`, `cpf`, ...) are dropped,
 *   except booleans and null (`has_phone: true`) and PostHog's own `$` keys;
 * - strings are searched for emails, CPF/CNPJ numbers and card numbers, which
 *   are replaced by `[redacted:<kind>]`;
 * - URLs, whole or inside text and `href` attributes, lose their query string,
 *   fragment and ID-like path segments;
 * - Dates, URLs and class instances are scrubbed as they would be serialised;
 * - object keys get the same string treatment (heatmap data is keyed by URL);
 * - top-level identity keys (`distinct_id`, `$session_id`, `$groups`, ...) are kept as is.
 *
 * The input is never mutated. This is a best-effort filter, a second line of
 * defence behind not sending personal data in the first place.
 */
export function scrubProperties(
  properties: Readonly<Record<string, unknown>>,
  options: ScrubOptions = {},
): Record<string, unknown> {
  const resolved = resolve(options);
  return scrubRecord(properties, resolved, 0, new WeakSet(), true);
}
