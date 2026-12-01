import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sumupSolo } from '../../supabase/functions/_shared/sumupSolo.js';

const readerId = 'rdr_0C2ATVQ255884AMMCT6ZVAJ0Q2';
const amountCents = 100;
const path = join(homedir(), '.tariq-sumup-solo-test.json');

async function run() {
  const action = process.argv[2];
  if (!['start', 'status'].includes(action)) throw Error('Bitte start oder status angeben.');
  const [apiKey, affiliateKey] = readFileSync(0, 'utf8').trimEnd().split('\n');
  const solo = sumupSolo({ apiKey, affiliateKey, merchantCode: 'M0TAJD', appId: 'TARIQ Fahrdienst Solo' });
  if (action === 'start') {
    // Reserve the attempt before sending a non-idempotent request.
    writeFileSync(path, JSON.stringify({ amountCents }), { mode: 0o600, flag: 'wx' });
    const checkout = await solo.start({ readerId, amountCents });
    writeFileSync(path, JSON.stringify({ amountCents, ...checkout }), { mode: 0o600 });
    console.log('Solo FB TT 5599: 1,00 EUR angefordert. Status separat prüfen.');
    return;
  }
  const attempt = JSON.parse(readFileSync(path, 'utf8'));
  if (!attempt.transactionId) throw Error('Start unklar. Zahlung im SumUp-Dashboard abgleichen.');
  const result = await solo.verify(attempt);
  console.log('SumUp-Status:', result.status);
}

run().catch(error => {
  console.error(error.code === 'EEXIST' ? 'Testversuch bereits gespeichert. Status prüfen.' : error.message);
  process.exitCode = 1;
});
