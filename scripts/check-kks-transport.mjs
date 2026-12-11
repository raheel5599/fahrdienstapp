// Offline interoperability check, deliberately limited to generated test identities.
import assert from 'node:assert/strict';
import {X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDta302, createDta302RealFile, latin1} from '../supabase/functions/_shared/dta302.js';
import {createTestPair, createRealPair, loadIdentity, loadIdentities} from '../tools/itsg-transport/pair.mjs';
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
    /Export/);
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

  const realFile = createDta302RealFile(dtaFixture, {reference: 28, createdAt: createdAt.toISOString()});
  assert.equal(realFile.physicalName, 'ESOL0028');
  assert.match(realFile.text, /^UNB[^']*\+2'/);
  assert.match(realFile.text, /REC\+RE-2026-001:0/);
  assert.throws(() => createRealPair(file, identity, createdAt), /Export/);
  assert.throws(() => createTestPair(realFile, identity, createdAt), /Export/);
  const realPair = createRealPair(realFile, identity, createdAt);
  assert.equal(realPair.orderName, 'ESOL0028.AUF');
  assert.equal(realPair.orderBytes.length, 348);
  writeFileSync(join(directory, 'real-envelope.der'), realPair.payload);
  openssl('cms', '-decrypt', '-binary', '-inform', 'DER', '-in', 'real-envelope.der',
    '-recip', 'recipient.pem', '-inkey', 'recipient.key', '-out', 'real-recovered.der');
  const realVerified = openssl('cms', '-verify', '-binary', '-inform', 'DER', '-in', 'real-recovered.der',
    '-CAfile', 'sender.pem', '-purpose', 'any');
  assert.deepEqual(realVerified, Buffer.from(latin1(realFile.text)));

  const dakIk = '107436557';
  openssl('req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-days', '1',
    '-subj', '/CN=Synthetic DAK recipient/OU=IK' + dakIk,
    '-keyout', 'dak.key', '-out', 'recipient-' + dakIk + '.pem');
  const dak = new X509Certificate(readFileSync(join(directory, 'recipient-' + dakIk + '.pem')));
  const identities = loadIdentities(directory, { ...routing, recipients: [{
    recipientIk: dakIk, recipientPhysicalIk: dakIk, recipientFingerprint: dak.fingerprint256.replaceAll(':', ''),
  }] });
  assert.equal(identities.get(routing.recipientIk).recipient.fingerprint256, recipient.fingerprint256);
  const dakFile = { ...file, text: file.text.replace('+' + routing.recipientIk + '+', '+' + dakIk + '+') };
  assert.throws(() => createTestPair(dakFile, identities.get(routing.recipientIk), createdAt), /Empfängerzuordnung/);
  const dakPair = createTestPair(dakFile, identities.get(dakIk), createdAt);
  assert.equal(Buffer.from(dakPair.orderBytes).toString('ascii').split(dakIk).length, 3);
  assert.notDeepEqual(dakPair.payload, securedBytes);
  console.log('§302 synthetic test: signed, encrypted, paired, decrypted and verified byte-for-byte.');
} catch (error) {
  if (error.stderr) console.error(String(error.stderr));
  throw error;
} finally {
  rmSync(directory, {recursive: true, force: true});
}
