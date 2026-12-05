import { z } from 'zod';

/** Schema for the properties of one event. Must describe an object. */
export type EventSchema = z.ZodType<Record<string, unknown>, Record<string, unknown>>;

/** Event names mapped to the schema of their properties. */
export type EventCatalog = Readonly<Record<string, EventSchema>>;

/** Names of the events in a catalog. */
export type EventName<C extends EventCatalog> = Extract<keyof C, string>;

/** Properties a caller passes for an event (the schema's input type). */
export type EventInput<C extends EventCatalog, E extends EventName<C>> = z.input<C[E]>;

/** Properties sent for an event, after validation (the schema's output type). */
export type EventOutput<C extends EventCatalog, E extends EventName<C>> = z.output<C[E]>;

/**
 * Lower snake_case, starting with a letter. PostHog reserves names starting
 * with `$` for its own events.
 */
export const EVENT_NAME_PATTERN: RegExp = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/** Thrown when a catalog is defined with an invalid event name. */
export class CatalogError extends Error {
  override readonly name = 'CatalogError';
}

/**
 * Declares the closed set of events an app may send and the shape of their
 * properties.
 *
 * Top-level `z.object` schemas are made strict, so a property that is not
 * declared fails validation instead of being sent. Nested objects follow their
 * own schema: use `z.strictObject` for them too. Event names must be lower snake_case
 * (see {@link EVENT_NAME_PATTERN}); an invalid name throws a
 * {@link CatalogError} when the module loads, not when the event is sent.
 *
 * @example
 * const catalog = defineCatalog({
 *   signup_completed: z.object({ method: z.enum(['email', 'google']) }),
 * });
 */
export function defineCatalog<const C extends EventCatalog>(catalog: C): C {
  const strict: Record<string, EventSchema> = {};
  for (const [name, schema] of Object.entries(catalog)) {
    if (!EVENT_NAME_PATTERN.test(name)) {
      throw new CatalogError(
        `Invalid event name "${name}". Use lower snake_case, for example "report_generated".`,
      );
    }
    // Only plain `z.object` is tightened; an explicit `z.looseObject` or
    // `.catchall()` is the author's choice and is kept.
    const isDefaultObject = schema instanceof z.ZodObject && schema.def.catchall === undefined;
    strict[name] = isDefaultObject ? schema.strict() : schema;
  }
  return Object.freeze(strict) as C;
}

/**
 * Returns the schema of an event declared in `catalog`, or `undefined`.
 * Only own keys count, so names such as `constructor` or `toString` are unknown.
 */
export function getEventSchema(catalog: EventCatalog, name: string): EventSchema | undefined {
  return Object.hasOwn(catalog, name) ? catalog[name] : undefined;
}
