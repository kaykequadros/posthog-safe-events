import { z } from 'zod';
import { defineCatalog } from '../src/index.js';

export const catalog = defineCatalog({
  signup_completed: z.object({
    method: z.enum(['email', 'google']),
    referrer_url: z.url().optional(),
  }),
  report_generated: z.object({
    report_type: z.enum(['monthly', 'yearly']),
    pages: z.number().int().positive(),
  }),
  note_saved: z.object({ note: z.string() }),
  app_opened: z.object({}),
});
