import React from 'react';

const labels = {
  pending: 'Wartet auf Rückmeldung',
  received: 'Empfang bestätigt · Inhaltsprüfung offen',
  accepted: 'Fehlerfreie Verarbeitung gemeldet',
  rejected: 'Ablehnung gemeldet',
  review: 'Rückmeldung im Postfach prüfen',
  not_sent: 'Kein Versand über die App bestätigt'
};

export default function DtaFeedback({ feedback }) {
  if (!feedback) return null;
  const { status, errorCodes, reason, receivedAt } = feedback;
  return <div aria-live="polite">
    <strong className={status === 'rejected' ? 'batch-blocked' : status === 'accepted' ? 'dta-ready' : undefined}>
      {labels[status] || 'Postfachabgleich derzeit nicht verfügbar'}
    </strong>
    {receivedAt && <small>{new Date(receivedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}</small>}
    {reason && <small>{reason}</small>}
    {errorCodes?.length > 0 && <small>Fehlercode {errorCodes.join(', ')}</small>}
    {status === 'rejected' && !reason && !errorCodes?.length && <small>Details im Abrechnungspostfach öffnen.</small>}
  </div>;
}
