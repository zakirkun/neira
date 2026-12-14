import 'dart:convert';

import 'package:crypto/crypto.dart';

final RegExp _e164Regex = RegExp(r'^\+[1-9]\d{7,14}$');
final RegExp _nonDigitsRegex = RegExp(r'\D');

/// Normalizes local or international phone numbers into canonical E.164 format.
/// Mirrors `@neira/common`'s `normalizePhoneToE164` byte-for-byte.
String normalizePhoneToE164(
  String rawPhone, {
  String defaultCountryCode = '62',
}) {
  final trimmed = rawPhone.trim();
  final hasLeadingPlus = trimmed.startsWith('+');
  final digitsOnly = trimmed.replaceAll(_nonDigitsRegex, '');
  final cleanCountryRaw = defaultCountryCode.replaceAll(_nonDigitsRegex, '');
  final cleanCountry = cleanCountryRaw.isEmpty ? '62' : cleanCountryRaw;

  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    throw const FormatException('INVALID_PHONE_NUMBER');
  }

  final String e164;
  if (hasLeadingPlus) {
    e164 = '+$digitsOnly';
  } else if (digitsOnly.startsWith('00') && digitsOnly.length > 9) {
    e164 = '+${digitsOnly.substring(2)}';
  } else if (digitsOnly.startsWith('0')) {
    e164 = '+$cleanCountry${digitsOnly.substring(1)}';
  } else {
    e164 = '+$digitsOnly';
  }

  if (!_e164Regex.hasMatch(e164)) {
    throw const FormatException('INVALID_PHONE_NUMBER');
  }
  return e164;
}

/// Deterministic privacy-preserving SHA-256 hash used by `POST /api/v1/contacts/match`.
/// Mirrors `@neira/common`'s `hashPhoneForContactMatch` (`sha256('neira:phone:$e164')`).
String hashPhoneForContactMatch(
  String rawPhone, {
  String defaultCountryCode = '62',
}) {
  final e164 = normalizePhoneToE164(
    rawPhone,
    defaultCountryCode: defaultCountryCode,
  );
  return sha256.convert(utf8.encode('neira:phone:$e164')).toString();
}

/// Safely hashes a list of phone numbers, skipping malformed entries and deduplicating.
List<String> extractContactPhoneHashes(
  Iterable<String> rawNumbers, {
  String defaultCountryCode = '62',
  int maxCount = 500,
}) {
  final seen = <String>{};
  for (final raw in rawNumbers) {
    if (seen.length >= maxCount) break;
    try {
      seen.add(
        hashPhoneForContactMatch(raw, defaultCountryCode: defaultCountryCode),
      );
    } on FormatException {
      // Ignore short codes or invalid numbers in device contacts
    }
  }
  return seen.toList(growable: false);
}

String maskPhoneNumber(String e164) {
  if (e164.length <= 6) return '***';
  return '${e164.substring(0, 4)}****${e164.substring(e164.length - 3)}';
}
