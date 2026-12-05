/** Placeholder that replaces path segments which look like identifiers. */
export const ID_PLACEHOLDER = ':id';

const ID_SEGMENT_PATTERNS: readonly RegExp[] = [
  /^\d+$/, // numeric IDs
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUID
  /^[0-9A-HJKMNP-TV-Z]{26}$/, // ULID (Crockford base32, upper case)
  /^[0-9a-f]{16,}$/i, // hex: Mongo ObjectId, hashes
  /@/, // an email used as a path segment
];

/** Returns true when a path segment looks like an identifier rather than a route name. */
export function looksLikeId(segment: string): boolean {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Malformed escapes are not IDs we can recognise; keep the raw segment.
  }
  return ID_SEGMENT_PATTERNS.some((pattern) => pattern.test(decoded));
}

const stripQuery = (value: string): string => value.replace(/\?.*$/s, '');

function templatePath(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => (segment !== '' && looksLikeId(segment) ? ID_PLACEHOLDER : segment))
    .join('/');
}

/**
 * Removes the query string and fragment from a URL or path and replaces
 * identifier-like path segments with `:id`. A hash route (`#/patients/42`) is
 * kept and templated the same way.
 *
 * `https://app.example.com/clinics/42/patients?email=a@b.co#notes`
 * becomes `https://app.example.com/clinics/:id/patients`.
 *
 * Slugs made of words (for example a person's name in the path) cannot be told
 * apart from route names, so prefer sending your router's route template when
 * you have one.
 */
export function sanitizeUrl(value: string): string {
  const hashIndex = value.indexOf('#');
  const beforeHash = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? '' : value.slice(hashIndex + 1);
  // Hash-router apps (`/#/patients/42`) keep their route, templated like a path.
  const hashRoute = fragment.startsWith('/') ? `#${templatePath(stripQuery(fragment))}` : '';

  const withoutQuery = stripQuery(beforeHash);
  const schemeMatch = /^([a-z][a-z0-9+.-]*:\/\/[^/]*)(.*)$/i.exec(withoutQuery);
  if (schemeMatch) {
    const [, origin = '', path = ''] = schemeMatch;
    return origin.replace(/^([^:]+:\/\/)[^@/]*@/, '$1') + templatePath(path) + hashRoute;
  }
  return templatePath(withoutQuery) + hashRoute;
}

/** Returns true when a string is an absolute http(s) URL or a root-relative path. */
export function isUrlLike(value: string): boolean {
  return /^https?:\/\//i.test(value) || (value.startsWith('/') && !value.startsWith('//'));
}
