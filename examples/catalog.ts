// One file declares every event the product sends. Reviewing an analytics
// change becomes reviewing a diff of this file.
import { z } from 'zod';
import { defineCatalog } from 'posthog-safe-events';

export const catalog = defineCatalog({
  signup_completed: z.object({
    method: z.enum(['email', 'google']),
  }),
  report_generated: z.object({
    report_type: z.enum(['monthly', 'yearly']),
    pages: z.number().int().positive(),
  }),
  checkout_started: z.object({
    plan: z.enum(['starter', 'pro']),
    billing_period: z.enum(['monthly', 'yearly']),
  }),
});
