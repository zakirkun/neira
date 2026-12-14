import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/contacts/data/phone_hash_util.dart';

void main() {
  group('phone_hash_util', () {
    test('normalizes local Indonesian and international numbers to E.164', () {
      expect(normalizePhoneToE164('0812-3456-7890'), '+6281234567890');
      expect(normalizePhoneToE164('+62 812 3456 7890'), '+6281234567890');
      expect(normalizePhoneToE164('006281234567890'), '+6281234567890');
      expect(normalizePhoneToE164('6281234567890'), '+6281234567890');
      expect(
        normalizePhoneToE164('0123456789', defaultCountryCode: '60'),
        '+60123456789',
      );
    });

    test('rejects invalid or too-short phone numbers', () {
      expect(() => normalizePhoneToE164('12345'), throwsFormatException);
      expect(() => normalizePhoneToE164('not-a-phone'), throwsFormatException);
    });

    test('produces backend-compatible SHA-256 contact hashes', () {
      final expected =
          sha256.convert(utf8.encode('neira:phone:+6281234567890')).toString();

      expect(hashPhoneForContactMatch('081234567890'), expected);
      expect(hashPhoneForContactMatch('+62 812-3456-7890'), expected);
      expect(expected.length, 64);
    });

    test('extractContactPhoneHashes deduplicates and skips malformed items', () {
      final hashes = extractContactPhoneHashes([
        '081234567890',
        '+62 812-3456-7890',
        '112',
        'invalid',
        '+14155552671',
      ]);

      expect(hashes.length, 2);
      expect(hashes, contains(hashPhoneForContactMatch('+6281234567890')));
      expect(hashes, contains(hashPhoneForContactMatch('+14155552671')));
    });

    test('masks E.164 phone numbers cleanly', () {
      expect(maskPhoneNumber('+6281234567890'), '+628****890');
    });
  });
}
