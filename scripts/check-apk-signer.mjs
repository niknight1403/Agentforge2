import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// apksigner versions use either "Signer #1" or "V2 Signer:" for the same certificate.
// Verify every certificate against the externally configured pin. Never use public-key digests.
export function checkApkSigner(output, pin) {
  const expected = String(pin || '').replaceAll(':', '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) throw Error('Invalid production certificate fingerprint');
  const lines = output.split(/\r?\n/).map(line => line.trim());
  const counts = lines.filter(line => line.startsWith('Number of signers:'));
  if (counts.length !== 1 || counts[0] !== 'Number of signers: 1') throw Error('Expected exactly one APK signer');
  const certs = lines.filter(line => /certificate SHA-256 digest:/i.test(line));
  if (!certs.length) throw Error('Missing APK certificate digest');
  for (const line of certs) {
    const match = /^(?:Signer #1|V[1234](?:\.1)? Signer:) certificate SHA-256 digest: ([0-9a-f]{64})$/i.exec(line);
    if (!match) throw Error('Unknown APK signer format');
    if (match[1].toLowerCase() !== expected) throw Error('Production certificate mismatch');
  }
  return expected;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Verified APK certificate SHA-256:', checkApkSigner(readFileSync(0, 'utf8'), process.env.EXPECTED_CERT));
}
