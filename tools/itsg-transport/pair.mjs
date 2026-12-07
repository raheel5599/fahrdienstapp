import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createKksTestAuf, createKksRealAuf } from '../../supabase/functions/_shared/kksAuf.js';
import { latin1 } from '../../supabase/functions/_shared/dta302.js';

const openssl = (args, input) => execFileSync('openssl', args, {
  input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000,
});

export function loadIdentity(directory, { senderIk, recipientIk, recipientPhysicalIk, recipientFingerprint }, recipientFile = 'recipient.pem') {
  if (![senderIk, recipientIk, recipientPhysicalIk].every(value => /^\d{9}$/.test(value ?? '')) ||
      !/^[a-f0-9]{64}$/i.test(recipientFingerprint ?? '')) {
    throw Error('Absender und bestätigte Empfängerzuordnung sind unvollständig.');
  }
  const key = join(directory, 'PRIVATE-KEY.encrypted.pem');
  const passin = 'file:' + join(directory, 'key-passphrase');
  const keyPublic = openssl(['pkey', '-in', key, '-passin', passin, '-pubout', '-outform', 'DER']);
  const response = openssl(['pkcs7', '-inform', 'DER', '-in', join(directory, 'sender.p7c'), '-print_certs']);
  const matches = (response.toString().match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [])
    .map(pem => new X509Certificate(pem))
    .filter(cert => cert.publicKey.export({ type: 'spki', format: 'der' }).equals(keyPublic));
  if (matches.length !== 1 || !matches[0].subject.split('\n').includes('OU=IK' + senderIk)) {
    throw Error('Zertifikatsantwort passt nicht eindeutig zum Absender-IK und Schlüssel.');
  }
  const recipient = new X509Certificate(readFileSync(join(directory, recipientFile)));
  if (recipient.fingerprint256.replaceAll(':', '').toLowerCase() !== recipientFingerprint.toLowerCase()) {
    throw Error('Empfängerzertifikat weicht vom bestätigten Fingerabdruck ab.');
  }
  return { senderIk, recipientIk, recipientPhysicalIk, sender: matches[0], recipient, key, passin };
}

export function loadIdentities(directory, { recipients = [], ...primary }) {
  if (!Array.isArray(recipients)) throw Error('Zusätzliche ITSG-Empfänger müssen als Liste konfiguriert sein.');
  const identities = new Map([[primary.recipientIk, loadIdentity(directory, primary)]]);
  for (const route of recipients) {
    const { recipientIk, recipientPhysicalIk, recipientFingerprint } = route;
    if (!/^\d{9}$/.test(recipientIk ?? '') || identities.has(recipientIk)) {
      throw Error('Zusätzliche Empfänger-IK ist ungültig oder doppelt.');
    }
    const identity = loadIdentity(directory,
      { senderIk: primary.senderIk, recipientIk, recipientPhysicalIk, recipientFingerprint },
      `recipient-${recipientIk}.pem`);
    if (!identity.recipient.subject.split('\n').includes('OU=IK' + recipientIk)) {
      throw Error('Zusätzliches Empfängerzertifikat passt nicht zum Empfänger-IK.');
    }
    identities.set(recipientIk, identity);
  }
  return identities;
}

function createPair(file, identity, createdAt, sentAt, {mode, indicator, filename, createAuf}) {
  const { sender, recipient, key, passin, senderIk, recipientIk, recipientPhysicalIk } = identity;
  const [, , from, to, , , , , testIndicator] = file.text.split("'")[0].split('+');
  if (file.mode !== mode || testIndicator !== indicator || from !== senderIk || to !== recipientIk ||
      !filename.test(file.physicalName)) {
    throw Error('Der Export passt nicht zur bestätigten Absender- und Empfängerzuordnung.');
  }
  for (const cert of [sender, recipient]) {
    if (cert.publicKey.asymmetricKeyType !== 'rsa' ||
        cert.publicKey.asymmetricKeyDetails.modulusLength !== 4096 ||
        Date.parse(cert.validFrom) > sentAt.getTime() || Date.parse(cert.validTo) < sentAt.getTime()) {
      throw Error('Ein ITSG-Zertifikat ist abgelaufen, noch nicht gültig oder hat einen unerwarteten Schlüsseltyp.');
    }
  }
  const clearBytes = latin1(file.text);
  const temp = mkdtempSync(join(tmpdir(), 'itsg-transport-'));
  try {
    const senderPem = join(temp, 'sender.pem');
    const recipientPem = join(temp, 'recipient.pem');
    writeFileSync(senderPem, sender.toString(), { mode: 0o600 });
    writeFileSync(recipientPem, recipient.toString(), { mode: 0o600 });
    const signed = openssl(['cms', '-sign', '-binary', '-nodetach', '-noattr', '-md', 'sha256',
      '-signer', senderPem, '-inkey', key, '-passin', passin,
      '-keyopt', 'rsa_padding_mode:pss', '-keyopt', 'rsa_mgf1_md:sha256',
      '-keyopt', 'rsa_pss_saltlen:32', '-outform', 'DER'], clearBytes);
    const payload = openssl(['cms', '-encrypt', '-binary', '-aes-256-cbc', '-recip', recipientPem,
      '-keyopt', 'rsa_padding_mode:oaep', '-keyopt', 'rsa_oaep_md:sha256',
      '-keyopt', 'rsa_mgf1_md:sha256', '-outform', 'DER'], signed);
    const order = createAuf({ clearBytes, securedBytes: payload, recipientPhysicalIk,
      transferNumber: Number(file.physicalName.slice(-3)), createdAt, sentAt });
    return { payload, ...order };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function createTestPair(file, identity, createdAt, sentAt = new Date()) {
  return createPair(file, identity, createdAt, sentAt, {
    mode: 'test', indicator: '0', filename: /^TSOL0\d{3}$/, createAuf: createKksTestAuf,
  });
}

export function createRealPair(file, identity, createdAt, sentAt = new Date()) {
  return createPair(file, identity, createdAt, sentAt, {
    mode: 'real', indicator: '2', filename: /^ESOL0\d{3}$/, createAuf: createKksRealAuf,
  });
}
