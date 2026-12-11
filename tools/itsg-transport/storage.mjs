import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const digest = value => createHash('sha256').update(value).digest('hex');

function privateDirectory(path) {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const stat = lstatSync(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) {
    throw Error('Ablageverzeichnis muss privat sein.');
  }
}

// Publish a whole export directory atomically. Concurrent requests reuse the
// winner, even if they generated different CMS bytes before the rename.
export function storeTestExport(root, recipientIk, id, files, buildEntries) {
  if (!/^\d{9}$/.test(recipientIk) || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw Error('Ungültige Kennung für die Dateiablage.');
  }
  privateDirectory(root);
  const recipientDirectory = join(root, recipientIk);
  privateDirectory(recipientDirectory);
  const destination = join(recipientDirectory, id);
  const fingerprint = digest(JSON.stringify(files.map(file => [file.physicalName, file.text])));
  const names = files.flatMap(file => [file.physicalName, file.physicalName + '.AUF']);
  if (names.some(name => !/^[TE]SOL0\d{3}(\.AUF)?$/.test(name)) || new Set(names).size !== names.length) {
    throw Error('Ungültige Dateinamen für die Ablage.');
  }

  function readStored() {
    const manifest = JSON.parse(readFileSync(join(destination, 'manifest.json'), 'utf8'));
    if (manifest.fingerprint !== fingerprint) throw Error('Die gespeicherte Lieferung weicht vom Export ab.');
    return Object.fromEntries(names.map(name => {
      const bytes = readFileSync(join(destination, name));
      if (manifest.checksums?.[name] !== digest(bytes)) throw Error('Die gespeicherte Lieferung ist beschädigt.');
      return [name, bytes];
    }));
  }

  try {
    lstatSync(destination);
    return readStored();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (error.path !== destination) throw error;
  }

  const entries = buildEntries();
  const staging = mkdtempSync(join(recipientDirectory, '.pending-'));
  try {
    const checksums = {};
    for (const name of names) {
      writeFileSync(join(staging, name), entries[name], { mode: 0o600, flag: 'wx' });
      checksums[name] = digest(entries[name]);
    }
    writeFileSync(join(staging, 'manifest.json'), JSON.stringify({ fingerprint, checksums }), { mode: 0o600, flag: 'wx' });
    try {
      renameSync(staging, destination);
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      return readStored();
    }
    return entries;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
