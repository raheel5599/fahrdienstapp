// §302 data intake for Fahrdienst. Match the configured receiving IK, since
// member insurer names and payer IKs can differ from the actual receiving site.
const inboxByRecipientIk = new Map([
  ['105313145', 'da@dta.aok.de'],
  ['107436557', 'inbox@tp5.arz-emmendingen.de'],
  ['661430035', 'edi302@iqvia-hss.de'],
  ['104593971', 'le-ek@bitmarck-daten.de'],
  ['104940005', 'dav-le@vdek-dav.de'],
]);

export function dta302MailRecipient(recipientIk) {
  return inboxByRecipientIk.get(recipientIk) ?? null;
}

export function dta302TestMailAllowed(recipientIk, payerIk) {
  return recipientIk === '105313145' ||
    (recipientIk === '107436557' && payerIk === '105830016');
}
