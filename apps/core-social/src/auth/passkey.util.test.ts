import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import {
  assertValidEcPublicKeySpki,
  parseAndVerifyClientData,
  parseAuthenticatorData,
  verifyPasskeyAssertionSignature,
} from './passkey.util';

test('WebAuthn ES256 Passkey clientData, authenticatorData, and ECDSA P-256 signature verify end-to-end', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spkiBase64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString(
    'base64url',
  );

  assert.doesNotThrow(() => assertValidEcPublicKeySpki(spkiBase64));

  const challenge = 'neira-webauthn-challenge-xyz';
  const clientDataJson = JSON.stringify({
    type: 'webauthn.get',
    challenge,
    origin: 'https://neira.app',
  });
  const clientDataJsonBase64 = Buffer.from(clientDataJson, 'utf8').toString('base64url');

  const parsedClient = parseAndVerifyClientData(clientDataJsonBase64, 'webauthn.get', challenge);
  assert.equal(parsedClient.challenge, challenge);
  assert.throws(
    () => parseAndVerifyClientData(clientDataJsonBase64, 'webauthn.create', challenge),
    /PASSKEY_TYPE_MISMATCH/,
  );

  // Build 37-byte WebAuthn authenticatorData: rpIdHash (32) + flags (UP|UV = 0x05) + signCount (uint32 BE = 7)
  const rpIdHash = createHash('sha256').update('neira.app').digest();
  const flags = Buffer.from([0x05]);
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(7, 0);
  const authData = Buffer.concat([rpIdHash, flags, counter]);
  const authDataBase64 = authData.toString('base64url');

  const parsedAuth = parseAuthenticatorData(authDataBase64);
  assert.equal(parsedAuth.userPresent, true);
  assert.equal(parsedAuth.userVerified, true);
  assert.equal(parsedAuth.signCount, 7);

  // Sign authenticatorData || SHA-256(clientDataJSON)
  const clientDataHash = createHash('sha256').update(Buffer.from(clientDataJson, 'utf8')).digest();
  const sigDer = sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);

  assert.equal(
    verifyPasskeyAssertionSignature({
      publicKeySpkiBase64: spkiBase64,
      authenticatorDataBase64: authDataBase64,
      clientDataJsonBase64,
      signatureBase64: sigDer.toString('base64url'),
    }),
    true,
  );

  // Tampered signature must fail
  const badSig = Buffer.from(sigDer);
  badSig[badSig.length - 1] ^= 0xff;
  assert.equal(
    verifyPasskeyAssertionSignature({
      publicKeySpkiBase64: spkiBase64,
      authenticatorDataBase64: authDataBase64,
      clientDataJsonBase64,
      signatureBase64: badSig.toString('base64url'),
    }),
    false,
  );
});

test('WebAuthn Ed25519 (COSE -8) Passkey SPKI and assertion verify cleanly', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spkiBase64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString(
    'base64url',
  );
  assert.equal(assertValidEcPublicKeySpki(spkiBase64), -8);

  const clientDataJson = JSON.stringify({
    type: 'webauthn.get',
    challenge: 'ed25519-chal',
    origin: 'https://neira.app',
  });
  const clientDataJsonBase64 = Buffer.from(clientDataJson, 'utf8').toString('base64url');
  const authData = Buffer.concat([
    createHash('sha256').update('neira.app').digest(),
    Buffer.from([0x05, 0x00, 0x00, 0x00, 0x01]),
  ]);
  const clientHash = createHash('sha256').update(Buffer.from(clientDataJson, 'utf8')).digest();
  const sig = sign(null, Buffer.concat([authData, clientHash]), privateKey);

  assert.equal(
    verifyPasskeyAssertionSignature({
      publicKeySpkiBase64: spkiBase64,
      authenticatorDataBase64: authData.toString('base64url'),
      clientDataJsonBase64,
      signatureBase64: sig.toString('base64url'),
    }),
    true,
  );
});
