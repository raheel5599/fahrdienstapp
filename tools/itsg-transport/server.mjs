import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { dta302MailRecipient, dta302RealMailAllowed, dta302TestMailAllowed } from '../../supabase/functions/_shared/dta302MailRoutes.js';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { storeTestExport } from './storage.mjs';
import { zipSync } from 'fflate';
import { createTestPair, createRealPair, loadIdentities } from './pair.mjs';

const directory = process.env.ITSG_DIRECTORY || '/run/itsg';
const { supabaseUrl, supabasePublishableKey, ...routing } = JSON.parse(
  readFileSync(directory + '/transport.json', 'utf8'),
);
const upstream = new URL('/functions/v1/manage-dta302', supabaseUrl);
if (upstream.protocol !== 'https:' || !supabasePublishableKey) throw Error('Supabase HTTPS und Publishable Key erforderlich.');
const identities = loadIdentities(directory, routing);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const run = promisify(execFile);
const feedbackLookups = new Map();
const feedbackCache = new Map();
const mailScript = fileURLToPath(new URL('./mail.py', import.meta.url));

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, message) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: message }));
  };
  const match = /^\/api\/itsg\/test\/([^/]+)(?:\/(mail-test|mail-status|real-ready|(?:real-)?(?:store|send|send-status|feedback)))?$/.exec(req.url ?? '');
  const [, id, action] = match ?? [];
  const real = action?.startsWith('real-') ?? false;
  const mailAction = real ? action.slice(5) : action;
  const mode = real ? 'real' : 'test';
  if (req.method !== 'POST' || !uuid.test(id ?? '')) {
    return fail(404, 'Unbekannter ITSG-Endpunkt.');
  }
  const authorization = req.headers.authorization;
  if (!/^Bearer [A-Za-z0-9._-]+$/.test(authorization ?? '')) return fail(401, 'Anmeldung erforderlich.');
  try {
    // The existing function authorizes the user and reconstructs the stored export.
    // Take no billing data, signing parameters or recipient values from the browser.
    const response = await fetch(upstream, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization, apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(action === 'real-ready'
        ? { action: 'real_route', insurerId: id, businessUnitCode: 'fahrdienst' }
        : { action: 'download', id, mode, forDispatch: real && mailAction === 'send', businessUnitCode: 'fahrdienst' }),
    });
    if (!response.ok) return fail([401, 403, 404, 409, 422].includes(response.status) ? response.status : 502,
      'Der gespeicherte §302-Testexport konnte nicht geladen werden.');
    const result = await response.json();
    if (action === 'real-ready') {
      if (process.env.ITSG_REAL_SEND !== '1' || !process.env.ITSG_MAIL_PASSWORD_FILE || !process.env.ITSG_STORAGE_DIRECTORY) {
        return fail(503, 'Echtversand, Postfach oder Ablage ist am Server noch nicht eingerichtet.');
      }
      const identity = identities.get(result.recipientIk);
      if (!dta302RealMailAllowed(result.recipientIk, result.payerIk) ||
        identity?.recipientPhysicalIk !== result.recipientIk ||
        !identity.recipient.subject.split('\n').includes('OU=IK' + result.recipientIk) ||
        Date.parse(identity.recipient.validFrom)>Date.now() || Date.parse(identity.recipient.validTo)<Date.now()) {
        return fail(422, 'Empfängerzertifikat oder physisches Empfänger-IK der Kasse fehlt oder ist ungültig.');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ready: true }));
    }
    if (result.id !== id || result.mode !== mode || !Array.isArray(result.files) ||
        result.files.length < 1 || result.files.length > 100) {
      return fail(422, 'Der gespeicherte Export ist kein unterstützter Testlauf.');
    }
    if (['mail-test', 'mail-status'].includes(mailAction)) {
      if (!process.env.ITSG_MAIL_PASSWORD_FILE) return fail(503, 'Das Abrechnungspostfach ist am Server noch nicht eingerichtet.');
      try {
        const { stdout } = await run('python3', [mailScript, mailAction, id], { timeout: 25000 });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(stdout);
      } catch {
        return fail(502, 'IONOS-Mailtest fehlgeschlagen. Serverkonfiguration prüfen.');
      }
    }
    const storageRoot = process.env.ITSG_STORAGE_DIRECTORY;
    if (['store', 'send', 'send-status', 'feedback'].includes(mailAction) && !storageRoot) return fail(503, 'Die geschützte Dateiablage ist noch nicht eingerichtet.');
    const recipientIks = new Set(result.files.map(file => file.text?.split("'", 1)[0].split('+')[3]));
    const [recipientIk] = recipientIks;
    if (recipientIks.size !== 1 || !identities.has(recipientIk)) {
      return fail(422, 'Empfänger-IK oder ITSG-Zertifikat der Lieferung fehlt.');
    }
    const deliveryDirectory = storageRoot && join(storageRoot, recipientIk, id);
    const sentFile = deliveryDirectory && join(deliveryDirectory, 'smtp-accepted');
    const attemptFile = deliveryDirectory && join(deliveryDirectory, 'smtp-attempt');
    const reply = (data) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(data));
    };
    const recipient = dta302MailRecipient(recipientIk);
    const payerIk = result.files[0]?.text?.match(/^UNB[^']*'UNH[^']*'FKT\+01\+\+\d{9}\+(\d{9})\+/)?.[1];
    const approvedRoute = real
      ? dta302RealMailAllowed(recipientIk, payerIk) && identities.get(recipientIk).recipientPhysicalIk === recipientIk && identities.get(recipientIk).recipient.subject.split('\n').includes('OU=IK' + recipientIk)
      : dta302TestMailAllowed(recipientIk, payerIk);
    const enabled = process.env[real ? 'ITSG_REAL_SEND' : 'ITSG_TEST_SEND'] === '1';
    const canSend = Boolean(payerIk && recipient && approvedRoute)
      && result.files.length === 1;
    if (mailAction === 'feedback') {
      if (!existsSync(sentFile)) return reply({status: 'not_sent'});
      if (!recipient || result.files.length !== 1 || !process.env.ITSG_MAIL_PASSWORD_FILE) {
        return fail(422, 'Für diese Lieferung kann das Postfach nicht geprüft werden.');
      }
      const {physicalName} = result.files[0];
      if (!/^[TE]SOL0\d{3}$/.test(physicalName)) return fail(422, 'Ungültige Transfernummer.');
      const cached = feedbackCache.get(id);
      if (cached?.expires > Date.now()) return reply(cached.result);

      let lookup = feedbackLookups.get(id);
      if (!lookup) {
        if (feedbackLookups.size >= 3) return fail(503, 'Postfachabgleich momentan ausgelastet.');
        const since = readFileSync(existsSync(attemptFile) ? attemptFile : sentFile, 'utf8');
        const hasDuplicate = readdirSync(join(storageRoot, recipientIk), {withFileTypes: true}).some(entry => {
          if (!entry.isDirectory() || entry.name === id || !uuid.test(entry.name)) return false;
          const previous = join(storageRoot, recipientIk, entry.name);
          return existsSync(join(previous, 'smtp-attempt')) && existsSync(join(previous, physicalName));
        });
        lookup = run('python3', [mailScript, 'feedback', id, recipient, physicalName,
          recipientIk, since, hasDuplicate ? '0' : '1'], {timeout: 26000, maxBuffer: 16384})
          .then(({stdout}) => {
            const result = JSON.parse(stdout);
            for (const [key, entry] of feedbackCache) {
              if (entry.expires <= Date.now()) feedbackCache.delete(key);
            }
            feedbackCache.set(id, {result, expires: Date.now() + 55000});
            return result;
          })
          .finally(() => feedbackLookups.delete(id));
        feedbackLookups.set(id, lookup);
      }
      try {
        return reply(await lookup);
      } catch {
        return fail(502, 'Rückmeldungen konnten nicht aus dem Abrechnungspostfach gelesen werden.');
      }
    }
    if (mailAction === 'send-status') {
      return reply({recipient, canSend: canSend && enabled, invoiceNumber: result.files[0].invoiceNumber, mode,
        status: existsSync(sentFile) ? 'submitted' : existsSync(attemptFile) ? 'unknown' : 'unsent'});
    }
    if (mailAction === 'send') {
      if (!enabled || !process.env.ITSG_MAIL_PASSWORD_FILE) {
        return fail(503, 'Versand ist für dieses Verfahren noch nicht eingerichtet.');
      }
      if (!payerIk || !recipient || !approvedRoute) {
        return fail(422, 'Für diese Annahmestelle ist kein Versand in diesem Verfahren freigegeben.');
      }
      if (result.files.length !== 1) return fail(422, 'Für eine E-Mail ist genau ein Dateipaar erforderlich. Einen neuen gebündelten Testexport erstellen.');
    }
    const buildEntries = () => {
      const entries = Object.create(null);
      const sentAt = new Date();
      const identity = identities.get(recipientIk);
      for (const file of result.files) {
        const makePair = real ? createRealPair : createTestPair;
        const { transferName, orderName, orderBytes, payload } = makePair(
          file, identity, new Date(result.createdAt), sentAt,
        );
        if (entries[transferName]) throw Error('Doppelte Transfernummer im Export.');
        entries[transferName] = payload;
        entries[orderName] = orderBytes;
      }
      return entries;
    };
    const entries = storageRoot
      ? storeTestExport(storageRoot, recipientIk, id, result.files, buildEntries)
      : buildEntries();
    if (mailAction === 'store') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ stored: true, pairCount: result.files.length }));
    }
    if (mailAction === 'send') {
      if (existsSync(sentFile)) return reply({status: 'submitted'});
      try {
        writeFileSync(attemptFile, new Date().toISOString(), {mode: 0o600, flag: 'wx'});
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        return reply({status: existsSync(sentFile) ? 'submitted' : 'unknown'});
      }
      try {
        const { stdout } = await run('python3', [mailScript, 'send-pair', id, recipient,
          result.files[0].physicalName, deliveryDirectory], {timeout: 30000});
        if (JSON.parse(stdout).submitted !== true) throw Error('SMTP outcome missing');
        writeFileSync(sentFile, new Date().toISOString(), {mode: 0o600, flag: 'wx'});
        return reply({status: 'submitted'});
      } catch {
        return reply({status: 'unknown'});
      }
    }
    const archive = zipSync(entries, { level: 0 });
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': archive.length });
    res.end(archive);
  } catch {
    fail(422, 'Dateipaar konnte nicht erzeugt werden. Empfängerzuordnung und ITSG-Zertifikate prüfen.');
  }
}).listen(8080, process.env.ITSG_LISTEN || '127.0.0.1');
