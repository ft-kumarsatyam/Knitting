// Local checks on an address. They can only rule an address out: nothing here proves
// that a mailbox exists, so nothing here can make an address Valid.

export const normalizeEmail = (value: string) => value.trim().replace(/^mailto:/i, '').toLowerCase();

const EMAIL = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

export const isEmailSyntax = (value: string) => {
  const [local = ''] = value.split('@');

  return (
    value.length <= 254 &&
    local.length <= 64 &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    !value.includes('..') &&
    EMAIL.test(value)
  );
};

const ROLE_NAMES = new Set([
  'admin',
  'billing',
  'careers',
  'career',
  'contact',
  'enquiries',
  'founders',
  'hello',
  'help',
  'hi',
  'hiring',
  'hr',
  'info',
  'jobs',
  'job',
  'mail',
  'marketing',
  'no-reply',
  'noreply',
  'office',
  'press',
  'recruiting',
  'recruitment',
  'sales',
  'support',
  'talent',
  'team',
]);

// A short list of well-known throwaway mail services, not a complete one.
const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com',
  'guerrillamail.com',
  'mailinator.com',
  'sharklasers.com',
  'temp-mail.org',
  'tempmail.com',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
]);

export const isRoleAddress = (address: string) => ROLE_NAMES.has(address.split('@')[0].split('+')[0]);

export const isDisposableAddress = (address: string) => DISPOSABLE_DOMAINS.has(address.split('@')[1] ?? '');

// The state a newly saved address starts in. Never VALID.
export const initialVerificationState = (address: string): 'UNVERIFIED' | 'ROLE_BASED' | 'DISPOSABLE' => {
  if (isDisposableAddress(address)) return 'DISPOSABLE';

  return isRoleAddress(address) ? 'ROLE_BASED' : 'UNVERIFIED';
};
