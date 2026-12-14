import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPhoneForContactMatch } from '@neira/common';
import { collectContactHashes } from './contacts.service';

test('collectContactHashes deduplicates raw local/international phones and skips invalid ones', () => {
  const expectedHash = hashPhoneForContactMatch('+6281234567890');
  const hashes = collectContactHashes({
    phones: ['0812-3456-7890', '+62 812 3456 7890', 'invalid'],
    phoneHashes: [expectedHash],
    defaultCountryCode: '62',
  });

  assert.deepEqual(hashes, [expectedHash]);
});
