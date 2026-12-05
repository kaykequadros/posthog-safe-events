import { describe, expect, it } from 'vitest';
import {
  defaultDetectors,
  detectPii,
  isValidCnpj,
  isValidCpf,
  passesLuhn,
  phoneDetector,
  redactString,
} from '../src/index.js';

// Public test values: valid check digits, not real people.
const CPF = '529.982.247-25';
const CPF_DIGITS = '52998224725';
const CNPJ = '11.222.333/0001-81';
const VISA = '4111 1111 1111 1111';
const AMEX = '378282246310005';

describe('check-digit validators', () => {
  it('accepts valid CPFs, formatted or not', () => {
    expect(isValidCpf(CPF)).toBe(true);
    expect(isValidCpf(CPF_DIGITS)).toBe(true);
  });

  it('rejects CPFs with wrong check digits, wrong length or repeated digits', () => {
    expect(isValidCpf('529.982.247-26')).toBe(false);
    expect(isValidCpf('5299822472')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
  });

  it('validates alphanumeric CNPJs (issued since July 2026)', () => {
    expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidCnpj('12ABC34501DE35')).toBe(true);
    expect(isValidCnpj('12.ABC.345/01DE-36')).toBe(false);
  });

  it('validates CNPJs', () => {
    expect(isValidCnpj(CNPJ)).toBe(true);
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
    expect(isValidCnpj('1122233300018')).toBe(false);
  });

  it('implements Luhn', () => {
    expect(passesLuhn(VISA)).toBe(true);
    expect(passesLuhn(AMEX)).toBe(true);
    expect(passesLuhn('4111 1111 1111 1112')).toBe(false);
    expect(passesLuhn('')).toBe(false);
  });
});

describe('redactString with the default detectors', () => {
  const redact = (value: string) => redactString(value, defaultDetectors);

  it.each([
    ['contact maria.silva+news@example.com.br now', 'contact [redacted:email] now'],
    [`cpf ${CPF}`, 'cpf [redacted:cpf]'],
    [`cpf ${CPF_DIGITS}`, 'cpf [redacted:cpf]'],
    [`cnpj ${CNPJ}`, 'cnpj [redacted:cnpj]'],
    ['cnpj 12.ABC.345/01DE-35', 'cnpj [redacted:cnpj]'],
    ['joão.silva@exemplo.com.br', '[redacted:email]'],
    ['/invite/maria%40example.com', '/invite/[redacted:email]'],
    [`ends a sentence ${CPF}.`, 'ends a sentence [redacted:cpf].'],
    [`card ${VISA}`, 'card [redacted:card]'],
    [`card ${AMEX}`, 'card [redacted:card]'],
    ['card 4111-1111-1111-1111', 'card [redacted:card]'],
    ['card 3782 822463 10005', 'card [redacted:card]'],
    // A rejected longer match must not hide the card inside it (found by fast-check).
    [`2 ${VISA} `, '2 [redacted:card] '],
    [`order 12 ${VISA}`, 'order 12 [redacted:card]'],
    [`${VISA} 123`, '[redacted:card] 123'],
  ])('redacts %j', (input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  // The other direction: values that look numeric but are not personal data must survive.
  it.each([
    ['a millisecond timestamp', '1733400000000'],
    ['a UUID', '9b2f4c1e-52f8-4c2e-9a1d-529982247250'],
    ['11 digits inside a longer token', 'order_52998224725x'],
    ['11 digits with invalid CPF check digits', '12345678901'],
    ['a 16-digit number failing Luhn', '4111111111111112'],
    ['an ISO date', '2026-12-05T10:00:00.000Z'],
    ['a version string', '1.457.11'],
    ['a price', 'R$ 1.234,56'],
    ['a compact timestamp', '20261205000057'],
    ['a decimal', '0.4111111111111111'],
    ['a UUID whose first groups pass Luhn', '41111111-1111-1111-abcd-123456789012'],
    ['a list of small numbers', '2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23'],
  ])('keeps %s', (_label, input) => {
    expect(redact(input)).toBe(input);
  });

  it('is stable when run twice', () => {
    const once = redact(`${CPF} ${VISA} a@b.co`);
    expect(redact(once)).toBe(once);
  });
});

describe('phoneDetector (opt-in)', () => {
  it.each(['+5531999998888', '(31) 99999-8888', '(31) 3333-4444'])('redacts %j', (phone) => {
    expect(redactString(`call ${phone}`, [phoneDetector])).toBe('call [redacted:phone]');
  });

  it('is not part of the default set', () => {
    expect(defaultDetectors).not.toContain(phoneDetector);
  });
});

describe('custom detectors', () => {
  it('redacts every match even without the global flag', () => {
    const detector = { name: 'code', pattern: /XYZ-\d+/ };
    expect(redactString('XYZ-1 and XYZ-2', [detector])).toBe('[redacted:code] and [redacted:code]');
  });
});

describe('performance', () => {
  // A quadratic pattern takes seconds here and blocks the browser's main thread.
  it.each([
    ['a long run of email characters', 'a'.repeat(200_000)],
    ['many @ signs', 'a@'.repeat(100_000)],
    ['a long domain', `x@${'b.'.repeat(100_000)}`],
    ['many digits', '1 '.repeat(100_000)],
    ['many card-shaped groups failing Luhn', '2222 '.repeat(50_000)],
    ['many digit pairs', '2 4'.repeat(70_000)],
  ])('stays linear on %s', (_label, input) => {
    const start = performance.now();
    redactString(input, [...defaultDetectors, phoneDetector]);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('detectPii', () => {
  it('names the detectors that match', () => {
    expect(detectPii(`x ${CPF} y@z.io`, defaultDetectors).sort()).toEqual(['cpf', 'email']);
  });

  it('ignores matches that fail validation', () => {
    expect(detectPii('12345678901', defaultDetectors)).toEqual([]);
  });
});
