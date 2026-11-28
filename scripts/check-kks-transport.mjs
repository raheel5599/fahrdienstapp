// Offline interoperability check, deliberately limited to generated test identities.
import assert from 'node:assert/strict';
import {X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDta302, latin1} from '../supabase/functions/_shared/dta302.js';
import {createTestPair, loadIdentity} from '../tools/itsg-transport/pair.mjs';
import {dtaFixture} from '../tests/fixtures/dta302.js';

const directory = mkdtempSync(join(tmpdir(), 'kks-synthetic-'));
const openssl = (...args) => execFileSync('openssl', args, {cwd: directory, stdio: ['ignore', 'pipe', 'pipe']});
try {
  const senderIk = dtaFixture.senderIk ?? createDta302(dtaFixture, {
    reference: 27, createdAt: new Date().toISOString(),
  }).files[0].text.split('+')[2];
  for (const identity of ['sender', 'recipient']) {
    openssl('req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-days', '1',
      '-subj', '/CN=Synthetic KKS ' + identity + '/OU=IK' + senderIk, '-keyout', identity + '.key', '-out', identity + '.pem');
  }

  const createdAt = new Date();
  const {files: [file]} = createDta302(dtaFixture, {reference: 27, createdAt: createdAt.toISOString()});
  const clearBytes = Buffer.from(latin1(file.text));
  writeFileSync(join(directory, 'key-passphrase'), 'synthetic-test-only\n');
  openssl('pkcs8', '-topk8', '-in', 'sender.key', '-out', 'PRIVATE-KEY.encrypted.pem',
    '-passout', 'file:key-passphrase');
  openssl('crl2pkcs7', '-nocrl', '-certfile', 'sender.pem', '-outform', 'DER', '-out', 'sender.p7c');
  const recipient = new X509Certificate(readFileSync(join(directory, 'recipient.pem')));
  const routing = {
    senderIk, recipientIk: file.text.split('+')[3], recipientPhysicalIk: '999000222',
    recipientFingerprint: recipient.fingerprint256.replaceAll(':', ''),
  };
  assert.throws(() => loadIdentity(directory, {...routing, recipientFingerprint: '0'.repeat(64)}),
    /Empfängerzertifikat/);
  const identity = loadIdentity(directory, routing);
  assert.throws(() => createTestPair({...file, mode: 'production'}, identity, createdAt),
    /Testexport/);
  const {orderBytes, orderName, payload: securedBytes} = createTestPair(file, identity, createdAt);
  writeFileSync(join(directory, 'enveloped.der'), securedBytes);
  assert.equal(orderName, 'TSOL0027.AUF');
  assert.equal(orderBytes.length, 348);
  assert.equal(Number(Buffer.from(orderBytes).toString('ascii', 190, 202)), securedBytes.length);

  const envelope = openssl('cms', '-cmsout', '-print', '-inform', 'DER', '-in', 'enveloped.der').toString();
  assert.match(envelope, /rsaesOaep/);
  assert.match(envelope, /aes-256-cbc/);
  assert.match(envelope, /sha256/);
  openssl('cms', '-decrypt', '-binary', '-inform', 'DER', '-in', 'enveloped.der',
    '-recip', 'recipient.pem', '-inkey', 'recipient.key', '-out', 'recovered.der');
  const signature = openssl('cms', '-cmsout', '-print', '-inform', 'DER', '-in', 'recovered.der').toString();
  assert.match(signature, /rsassaPss/);
  assert.match(signature, /sha256/);

  const verified = openssl('cms', '-verify', '-binary', '-inform', 'DER', '-in', 'recovered.der',
    '-CAfile', 'sender.pem', '-purpose', 'any');
  assert.deepEqual(verified, clearBytes);
  console.log('§302 synthetic test: signed, encrypted, paired, decrypted and verified byte-for-byte.');
} catch (error) {
  if (error.stderr) console.error(String(error.stderr));
  throw error;
} finally {
  rmSync(directory, {recursive: true, force: true});
}
