import { describe, expect, it } from 'vitest';
import { sanitizeUrl } from '../src/index.js';

describe('sanitizeUrl', () => {
  it.each([
    [
      'https://app.example.com/clinics/42/patients?email=a@b.co#notes',
      'https://app.example.com/clinics/:id/patients',
    ],
    ['/patients/9b2f4c1e-52f8-4c2e-9a1d-3e5f7a9b1c2d/notes', '/patients/:id/notes'],
    ['/orders/01J9Z8Q4R6ZKX2M3N4P5Q6R7S8/receipt', '/orders/:id/receipt'],
    ['/users/65f1c2a9e4b0a1b2c3d4e5f6', '/users/:id'],
    ['/invite/maria%40example.com', '/invite/:id'],
    ['https://user:secret@example.com/a', 'https://example.com/a'],
    ['/settings/billing', '/settings/billing'],
    ['https://app.io/#/patients/42/notes?tab=1', 'https://app.io/#/patients/:id/notes'],
    ['/app#section-2', '/app'],
    ['https://example.com', 'https://example.com'],
    ['/bad/%E0%A4%A', '/bad/%E0%A4%A'],
  ])('%s -> %s', (input, expected) => {
    expect(sanitizeUrl(input)).toBe(expected);
  });

  it('is idempotent', () => {
    const once = sanitizeUrl('https://x.io/a/123?q=1');
    expect(sanitizeUrl(once)).toBe(once);
  });
});
