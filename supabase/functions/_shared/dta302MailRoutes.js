// §302 data intake for Fahrdienst. Match the configured receiving IK, since
// member insurer names and payer IKs can differ from the actual receiving site.
const inboxByRecipientIk = new Map([
  ['105313145', 'da@dta.aok.de'],
  ['105810615', 'da@dta.aok.de'],
  ['107436557', 'inbox@tp5.arz-emmendingen.de'],
  ['661430035', 'edi302@iqvia-hss.de'],
  ['104593971', 'le-ek@bitmarck-daten.de'],
  ['104940005', 'dav-le@vdek-dav.de'],
]);

export function dta302MailRecipient(recipientIk) {
  return inboxByRecipientIk.get(recipientIk) ?? null;
}

export function dta302TestMailAllowed(recipientIk, payerIk) {
  return (['105313145','105810615'].includes(recipientIk) && payerIk === '105313145') ||
    (recipientIk === '107436557' && payerIk === '105830016');
}

const realRecipientByPayerIk = new Map([
  ['105313145', '105810615'], // AOK Hessen
  ['104940005', '104940005'], // BARMER
  ['105830016', '107436557'], // DAK
  ['103170002', '107436557'], // hkk
  ['101575519', '661430035'], // TK
  ['101570104', '661430035'], // HEK
  ['102171012', '104593971'], // KKH
]);

export function dta302RealMailAllowed(recipientIk, payerIk) {
  return Boolean(recipientIk && realRecipientByPayerIk.get(payerIk) === recipientIk);
}
