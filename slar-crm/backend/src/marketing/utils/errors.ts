import { HttpError } from '../../utils/access';

const errors = {
  MARKETING_DISABLED: [503, 'Marketing is disabled'],
  PERMISSION_DENIED: [403, 'Marketing access denied'],
  SCOPE_DENIED: [403, 'Scope access denied'],
  INVALID_REQUEST: [400, 'Invalid marketing request'],
  NOT_FOUND: [404, 'Marketing record not found'],
  DUPLICATE: [409, 'Marketing record already exists'],
  INVALID_TRANSITION: [409, 'Invalid marketing transition'],
  CONSENT_REQUIRED: [403, 'Consent is required'],
  SUPPRESSED: [403, 'Recipient is suppressed'],
  APPROVAL_REQUIRED: [409, 'Current approval required'],
  STALE_REVISION: [409, 'Revision is stale'],
  PROMOTION_EXPIRED: [409, 'Promotion is outside its validity period'],
  DATABASE_CONFLICT: [409, 'Conflicting operation'],
  EMAIL_DISABLED: [503, 'Marketing email is disabled'],
  LIVE_DISABLED: [503, 'Live delivery is not available'],
  PILOT_DESTINATION_DENIED: [403, 'Destination or format is outside the approved Meta pilot'],
  PILOT_LIMIT: [409, 'The pilot publication limit has been reached'],
  PUBLICATION_UNCERTAIN: [409, 'Resolve the uncertain publication before proceeding'],
  RECIPIENTS_REQUIRED: [409, 'Prepare current recipients first'],
  EVENT_UNVERIFIED: [409, 'The event date is not verified'],
  NOT_CONFIGURED: [503, 'Not configured'],
  INVALID_TOKEN: [400, 'This link is not valid'],
  INVALID_SIGNATURE: [401, 'Invalid signature'],
  PAYLOAD_TOO_LARGE: [413, 'Request is too large'],
  SOCIAL_DISABLED: [503, 'Social media is disabled'],
  CONNECTION_INVALID: [400, 'This connection attempt is not valid any more'],
  CONNECTION_DENIED: [403, 'The provider did not grant access'],
  PROVIDER_FAILED: [502, 'The provider did not complete the request'],
  ACCOUNT_IN_USE: [409, 'This account is already connected elsewhere'],
  ACCOUNT_UNAVAILABLE: [409, 'The account cannot be used'],
  CREDENTIAL_UNAVAILABLE: [409, 'Reconnect the account'],
  STORAGE_UNAVAILABLE: [503, 'File storage is not available'],
  SCHEDULER_DISABLED: [503, 'Scheduling is disabled'],
  OCCURRENCE_REQUIRED: [409, 'Choose the year of the event first'],
  EVENT_PASSED: [409, 'The event date is over'],
  ALREADY_EXECUTED: [409, 'This campaign was already executed'],
  RECIPIENTS_CHANGED: [409, 'The recipients differ from the scheduled ones'],
  SCHEDULE_INTERRUPTED: [409, 'The execution was stopped'],
} as const;

export function failure(code: keyof typeof errors, detail?: string) {
  const [status, message] = errors[code];
  return new HttpError(status, code, detail ?? message);
}

export function safeError(error: unknown) {
  if (error instanceof HttpError) return error;
  const code = (error as { code?: string } | null)?.code;
  if (code === 'P2002') return failure('DUPLICATE');
  if (code === 'P2025') return failure('NOT_FOUND');
  if (code === 'P2034' || code === 'P2003') return failure('DATABASE_CONFLICT');
  if (code === 'P2010' && (error as { meta?: { code?: string } }).meta?.code === '40001')
    return failure('DATABASE_CONFLICT');
  return new HttpError(500, 'INTERNAL_ERROR', 'Marketing request failed');
}
