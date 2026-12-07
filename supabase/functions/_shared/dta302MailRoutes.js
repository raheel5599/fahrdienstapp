// §302 data intake for Fahrdienst. Match the configured receiving IK, since
// member insurer names and payer IKs can differ from the actual receiving site.
const inboxByRecipientIk = new Map([
  ['105313145', 'da@dta.aok.de'],
  ['107436557', 'inbox@tp5.arz-emmendingen.de'],
  ['104940005', 'dav-le@vdek-dav.de'],
]);

export function dta302MailRecipient(recipientIk) {
  return inboxByRecipientIk.get(recipientIk) ?? null;
}
