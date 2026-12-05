export { CatalogError, EVENT_NAME_PATTERN, defineCatalog, getEventSchema } from './catalog.js';
export type { EventCatalog, EventInput, EventName, EventOutput, EventSchema } from './catalog.js';

export { TrackError, createTracker } from './tracker.js';
export type {
  SendFn,
  TrackIssue,
  TrackIssueKind,
  TrackResult,
  Tracker,
  TrackerOptions,
} from './tracker.js';

export { createBeforeSend, isPostHogInternalEvent } from './before-send.js';
export type {
  BeforeSendIssue,
  BeforeSendIssueKind,
  BeforeSendOptions,
  CaptureResultLike,
} from './before-send.js';

export {
  CIRCULAR,
  DEFAULT_IDENTITY_KEYS,
  DEFAULT_SENSITIVE_KEYS,
  TRUNCATED,
  scrubProperties,
} from './scrub/scrub.js';
export type { ScrubOptions, SensitiveKeys } from './scrub/scrub.js';

export {
  cardDetector,
  cnpjDetector,
  cpfDetector,
  defaultDetectors,
  detectPii,
  emailDetector,
  isValidCnpj,
  isValidCpf,
  passesLuhn,
  phoneDetector,
  redactString,
} from './scrub/detectors.js';
export type { Detector } from './scrub/detectors.js';

export { ID_PLACEHOLDER, sanitizeUrl } from './scrub/url.js';
