import test from 'node:test';
import assert from 'node:assert/strict';
import { checkApkSigner } from '../../scripts/check-apk-signer.mjs';

const pin = 'ab'.repeat(32);
const one = 'Number of signers: 1\n';
const line = 'V2 Signer: certificate SHA-256 digest: ' + pin;

test('apksigner accepts verified modern and legacy single-signer formats', () => {
  assert.equal(checkApkSigner(one + line, pin), pin);
  assert.equal(checkApkSigner(one + line.replace('V2 Signer:', 'Signer #1'), Array(32).fill('AB').join(':')), pin);
  assert.equal(checkApkSigner(one + line + '\r\n' + line.replace('V2', 'V3'), pin), pin);
});

test('missing pins, public keys, extra signers and mixed certificates fail closed', () => {
  for (const output of [one, line, one + line.replace('certificate', 'public key'),
    one + line.replace('V2 Signer:', 'Signer #2'), one.replace('1', '2') + line,
    one + line + '\n' + line.replace(pin, 'cd'.repeat(32)), one + line + ' extra']) {
    assert.throws(() => checkApkSigner(output, pin));
  }
  assert.throws(() => checkApkSigner(one + line, ''));
  assert.throws(() => checkApkSigner(one + line, 'cd'.repeat(32)));
});
