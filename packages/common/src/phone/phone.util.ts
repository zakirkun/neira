import { createHash, createHmac } from 'node:crypto';
import { resolveRequiredSecret } from '../security/secret-config.util';

const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Normalizes local or international phone numbers into canonical E.164 format.
 * Defaults local leading `0` numbers to Indonesia (+62) unless another defaultCountryCode is given.
 */
export function normalizePhoneToE164(rawPhone: string, defaultCountryCode = '62'): string {
  const trimmed = rawPhone.trim();
  const hasLeadingPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');
  const cleanCountry = defaultCountryCode.replace(/\D/g, '') || '62';

  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    throw new Error('INVALID_PHONE_NUMBER');
  }

  let e164: string;
  if (hasLeadingPlus) {
    e164 = `+${digitsOnly}`;
  } else if (digitsOnly.startsWith('00') && digitsOnly.length > 9) {
    e164 = `+${digitsOnly.slice(2)}`;
  } else if (digitsOnly.startsWith('0')) {
    e164 = `+${cleanCountry}${digitsOnly.slice(1)}`;
  } else {
    e164 = `+${digitsOnly}`;
  }

  if (!E164_REGEX.test(e164)) {
    throw new Error('INVALID_PHONE_NUMBER');
  }
  return e164;
}

/**
 * Converts a normalized or raw phone number into a WhatsApp Baileys JID (`62812...@s.whatsapp.net`).
 */
export function phoneToWhatsAppJid(rawPhone: string, defaultCountryCode = '62'): string {
  const e164 = normalizePhoneToE164(rawPhone, defaultCountryCode);
  return `${e164.slice(1)}@s.whatsapp.net`;
}

/**
 * Privacy-preserving deterministic SHA-256 hash of canonical E.164 phone numbers for Contact Discovery.
 * Matches the client-side hash format sent by Flutter mobile during contact discovery.
 */
export function hashPhoneForContactMatch(rawPhone: string, defaultCountryCode = '62'): string {
  const e164 = normalizePhoneToE164(rawPhone, defaultCountryCode);
  return createHash('sha256').update(`neira:phone:${e164}`).digest('hex');
}

export function resolveContactHashPepper(): string {
  return resolveRequiredSecret(['CONTACT_HASH_PEPPER'], {
    devFallback: 'dev_neira_contact_hash_pepper_replace_in_production_32chars',
    minLength: 32,
    label: 'CONTACT_HASH_PEPPER',
  });
}

/**
 * Server-side HMAC-SHA256 peppering over the client contact hash (`hashPhoneForContactMatch`)
 * so database dumps of `users.phone_hash` cannot be reversed via phone-range rainbow tables.
 */
export function pepperContactPhoneHash(
  clientSha256Hex: string,
  pepper = resolveContactHashPepper(),
): string {
  return createHmac('sha256', pepper)
    .update(`neira:contact-v2:${clientSha256Hex.trim().toLowerCase()}`)
    .digest('hex');
}

export function hashPhoneForServerStorage(
  rawPhone: string,
  defaultCountryCode = '62',
  pepper = resolveContactHashPepper(),
): string {
  return pepperContactPhoneHash(hashPhoneForContactMatch(rawPhone, defaultCountryCode), pepper);
}

export function maskPhoneNumber(e164: string): string {
  if (e164.length <= 6) return '***';
  return `${e164.slice(0, 4)}****${e164.slice(-3)}`;
}
