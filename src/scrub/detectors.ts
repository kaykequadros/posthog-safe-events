/**
 * A detector finds one kind of personal data inside a string value.
 *
 * `validate` runs on each match and lets a detector reject false positives (for
 * example, a CPF with wrong check digits). Patterns without the global flag are
 * made global, so every occurrence is redacted.
 */
export interface Detector {
  readonly name: string;
  readonly pattern: RegExp;
  readonly validate?: (match: string) => boolean;
}

// Boundaries that stop a match from starting or ending inside a longer token,
// such as a UUID, a hash, a decimal number or a millisecond timestamp. A
// trailing dot is allowed when it ends a sentence.
const START = '(?<![0-9A-Za-z.-])';
const END = '(?![0-9A-Za-z-]|\\.\\d)';

const onlyDigits = (value: string): string => value.replace(/\D/g, '');

const allSameDigit = (digits: string): boolean => /^(\d)\1*$/.test(digits);

/** Mod-11 check digit used by CPF and CNPJ. */
function mod11CheckDigit(digits: string, weights: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) {
    sum += Number(digits[i]) * (weights[i] ?? 0);
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Returns true when `value` is a CPF (Brazilian individual taxpayer ID) with valid check digits. */
export function isValidCpf(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || allSameDigit(digits)) return false;
  const first = mod11CheckDigit(digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = mod11CheckDigit(digits, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(digits[9]) && second === Number(digits[10]);
}

// `YYYYMMDDHHMMSS` timestamps are 14 digits, like an unformatted CNPJ.
const COMPACT_TIMESTAMP =
  /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/;

/**
 * Returns true when `value` is a CNPJ (Brazilian company ID) with valid check
 * digits. Accepts the numeric format and the alphanumeric one issued since
 * July 2026, where each of the first 12 characters is worth its char code - 48.
 */
export function isValidCnpj(value: string): boolean {
  const chars = value.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}\d{2}$/.test(chars) || allSameDigit(chars)) return false;
  if (COMPACT_TIMESTAMP.test(chars)) return false;
  const weighted = (weights: readonly number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i += 1) {
      sum += (chars.charCodeAt(i) - 48) * (weights[i] ?? 0);
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const first = weighted([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = weighted([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(chars[12]) && second === Number(chars[13]);
}

/** Luhn checksum, used by payment card numbers. */
export function passesLuhn(value: string): boolean {
  const digits = onlyDigits(value);
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

/**
 * Emails, including non-ASCII local parts and the percent-encoded `%40` form
 * found in URLs. The lookbehind keeps matching linear on long strings: a match
 * can only start where a run of local-part characters starts.
 */
export const emailDetector: Detector = {
  name: 'email',
  pattern:
    /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu,
};

export const cpfDetector: Detector = {
  name: 'cpf',
  pattern: new RegExp(`${START}(?:\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}|\\d{11})${END}`, 'g'),
  validate: isValidCpf,
};

export const cnpjDetector: Detector = {
  name: 'cnpj',
  pattern: new RegExp(
    `${START}(?:[0-9A-Z]{2}\\.[0-9A-Z]{3}\\.[0-9A-Z]{3}/[0-9A-Z]{4}-\\d{2}|[0-9A-Z]{12}\\d{2})${END}`,
    'g',
  ),
  validate: isValidCnpj,
};

/**
 * Payment card numbers, 15 to 19 digits starting with 2 to 6 (the major
 * networks) and passing Luhn, written the way cards are printed: contiguous,
 * in groups of four (with up to three more digits at the end), or as American
 * Express's 4-6-5. Groups are separated by a space or a dash. Starting digits of
 * 1 are excluded on purpose, so millisecond timestamps are never matched.
 */
export const cardDetector: Detector = {
  name: 'card',
  pattern: new RegExp(
    `${START}[2-6](?:\\d{14,18}|\\d{3}(?:[ -]\\d{4}){3}(?:[ -]\\d{1,3})?|\\d{3}[ -]\\d{6}[ -]\\d{5})${END}`,
    'g',
  ),
  validate: (match) => {
    const length = onlyDigits(match).length;
    return length >= 15 && length <= 19 && passesLuhn(match);
  },
};

/**
 * Phone numbers in E.164 form (`+5531999998888`) or the formatted Brazilian form
 * (`(31) 99999-8888`). Not in the default set: digit runs are too ambiguous to
 * redact without context. Add it when your properties carry free text.
 */
export const phoneDetector: Detector = {
  name: 'phone',
  pattern: /(?<![\w+])(?:\+[1-9]\d{7,14}|\(\d{2}\)\s?9?\d{4}-\d{4})(?!\d)/g,
};

/** Detectors applied when none are configured. */
export const defaultDetectors: readonly Detector[] = [
  emailDetector,
  cnpjDetector,
  cpfDetector,
  cardDetector,
];

export const redactionMarker = (detectorName: string): string => `[redacted:${detectorName}]`;

const globalCopies = new WeakMap<RegExp, RegExp>();
const stickyCopies = new WeakMap<RegExp, RegExp>();

function copyWithFlag(pattern: RegExp, flag: 'g' | 'y', cache: WeakMap<RegExp, RegExp>): RegExp {
  let copy = cache.get(pattern);
  if (copy === undefined) {
    copy = new RegExp(pattern.source, `${pattern.flags.replace(/[gy]/g, '')}${flag}`);
    cache.set(pattern, copy);
  }
  return copy;
}

/** Returns a global, non-sticky version of a pattern, so every match is found. */
function asGlobal(pattern: RegExp): RegExp {
  return pattern.global && !pattern.sticky ? pattern : copyWithFlag(pattern, 'g', globalCopies);
}

/** True when a match may end right before `index`: the next character does not continue a token. */
function canEndAt(value: string, index: number): boolean {
  const next = value[index];
  if (next === undefined) return true;
  if (/[0-9A-Za-z-]/.test(next)) return false;
  return !(next === '.' && /\d/.test(value[index + 1] ?? ''));
}

/**
 * Looks for a validated match that starts at `start` and ends before `end`, for
 * when the longest match there failed validation: `4111 1111 1111 1111 123` is
 * not a card, but its first sixteen digits are.
 */
function shorterValidMatch(
  value: string,
  start: number,
  end: number,
  detector: Detector,
  validate: (match: string) => boolean,
): number | undefined {
  const sticky = copyWithFlag(detector.pattern, 'y', stickyCopies);
  // One character of context is enough for the lookbehinds the built-in patterns use.
  const from = Math.max(0, start - 1);
  for (let stop = end - 1; stop > start; stop -= 1) {
    if (!canEndAt(value, stop)) continue;
    sticky.lastIndex = start - from;
    const match = sticky.exec(value.slice(from, stop));
    if (match?.[0].length === stop - start && validate(match[0])) return stop;
  }
  return undefined;
}

/**
 * Finds the spans of `value` that `detector` recognises and validates. When a
 * match fails validation, shorter matches from the same start are tried, and the
 * search resumes one character later rather than after the rejected match: a
 * rejected `2 4111 1111 1111 1111` must not hide the card inside it.
 */
function findValidated(value: string, detector: Detector): [number, number][] {
  const pattern = asGlobal(detector.pattern);
  const { validate } = detector;
  const spans: [number, number][] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(value); match !== null; match = pattern.exec(value)) {
    const start = match.index;
    const end = start + match[0].length;
    if (end === start) {
      pattern.lastIndex = start + 1;
      continue;
    }
    if (validate === undefined || validate(match[0])) {
      spans.push([start, end]);
      continue;
    }
    const stop = shorterValidMatch(value, start, end, detector, validate);
    if (stop === undefined) {
      pattern.lastIndex = start + 1;
    } else {
      spans.push([start, stop]);
      pattern.lastIndex = stop;
    }
  }
  return spans;
}

/** Replaces every validated match of every detector in `value`. */
export function redactString(value: string, detectors: readonly Detector[]): string {
  let result = value;
  for (const detector of detectors) {
    const spans = findValidated(result, detector);
    if (spans.length === 0) continue;
    const parts: string[] = [];
    let last = 0;
    for (const [start, end] of spans) {
      parts.push(result.slice(last, start), redactionMarker(detector.name));
      last = end;
    }
    parts.push(result.slice(last));
    result = parts.join('');
  }
  return result;
}

/** Returns the names of the detectors that match somewhere in `value`. */
export function detectPii(value: string, detectors: readonly Detector[]): string[] {
  return detectors
    .filter((detector) => findValidated(value, detector).length > 0)
    .map((detector) => detector.name);
}
