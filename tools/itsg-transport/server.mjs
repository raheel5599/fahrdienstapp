import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { storeTestExport } from './storage.mjs';
import { zipSync } from 'fflate';
import { createTestPair, loadIdentities } from './pair.mjs';

const directory = process.env.ITSG_DIRECTORY || '/run/itsg';
const { supabaseUrl, supabasePublishableKey, ...routing } = JSON.parse(
  readFileSync(directory + '/transport.json', 'utf8'),
);
const upstream = new URL('/functions/v1/manage-dta302', supabaseUrl);
if (upstream.protocol !== 'https:' || !supabasePublishableKey) throw Error('Supabase HTTPS und Publishable Key erforderlich.');
const identities = loadIdentities(directory, routing);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const run = promisify(execFile);
const mailScript = fileURLToPath(new URL('./mail.py', import.meta.url));

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, message) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: message }));
  };
  const match = /^\/api\/itsg\/test\/([^/]+)(?:\/(mail-test|mail-status|store))?$/.exec(req.url ?? '');
  const [, id, mailAction] = match ?? [];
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
      body: JSON.stringify({ action: 'download', id, businessUnitCode: 'fahrdienst' }),
    });
    if (!response.ok) return fail([401, 403, 404].includes(response.status) ? response.status : 502,
      'Der gespeicherte §302-Testexport konnte nicht geladen werden.');
    const result = await response.json();
    if (result.id !== id || result.mode !== 'test' || !Array.isArray(result.files) ||
        result.files.length < 1 || result.files.length > 100) {
      return fail(422, 'Der gespeicherte Export ist kein unterstützter Testlauf.');
    }
    if (mailAction && mailAction !== 'store') {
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
    if (mailAction === 'store' && !storageRoot) return fail(503, 'Die geschützte Dateiablage ist noch nicht eingerichtet.');
    const recipientIks = new Set(result.files.map(file => file.text?.split("'", 1)[0].split('+')[3]));
    const [recipientIk] = recipientIks;
    if (recipientIks.size !== 1 || !identities.has(recipientIk)) {
      return fail(422, 'Empfänger-IK oder ITSG-Zertifikat der Lieferung fehlt.');
    }
    const buildEntries = () => {
      const entries = Object.create(null);
      const sentAt = new Date();
      const identity = identities.get(recipientIk);
      for (const file of result.files) {
        const { transferName, orderName, orderBytes, payload } = createTestPair(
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
    const archive = zipSync(entries, { level: 0 });
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': archive.length });
    res.end(archive);
  } catch {
    fail(422, 'Testdateipaar konnte nicht erzeugt werden. Empfängerzuordnung und ITSG-Zertifikate prüfen.');
  }
}).listen(8080, process.env.ITSG_LISTEN || '127.0.0.1');
