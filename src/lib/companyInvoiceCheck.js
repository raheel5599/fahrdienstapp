// Compare the saved invoice amounts in cents so the export cannot quietly reprice a ride.
function cents(value) {
  if (value == null || String(value).trim() === '') return NaN;
  const amount = Number(value) * 100;
  const rounded = Math.round(amount);
  return Number.isSafeInteger(rounded) && Math.abs(amount - rounded) < 0.000001 ? rounded : NaN;
}

export function companyInvoiceIssues(invoice, items) {
  const issues = [];
  const issuer = invoice.issuer_snapshot || {};
  if (!issuer.company_name || !issuer.street || !issuer.postal_code || !issuer.city)
    issues.push('Name oder Anschrift des Ausstellers im Rechnungsstand fehlt.');
  if (!issuer.tax_number && !issuer.vat_id)
    issues.push('Steuernummer oder USt-ID des Ausstellers fehlt.');
  if (!invoice.payer_name || !invoice.payer_address)
    issues.push('Name oder Anschrift des Rechnungsempfängers fehlt.');
  if (!invoice.invoice_number || !invoice.issue_date)
    issues.push('Rechnungsnummer oder Rechnungsdatum fehlt.');
  if (!invoice.service_date && !invoice.private_billing_month)
    issues.push('Leistungsdatum oder Leistungsmonat fehlt.');
  const rows = items.filter(item => item.invoice_id === invoice.id);
  if (!rows.length) return [...issues, 'Keine gespeicherten Rechnungspositionen vorhanden.'];
  const totals = {net_total: 0, vat_total: 0, gross_total: 0};
  for (const [index, row] of rows.entries()) {
    if (!row.description?.trim() || !(Number(row.quantity) > 0) || !Number.isFinite(Number(row.quantity)))
      issues.push('Bezeichnung oder Menge in Position ' + (index + 1) + ' prüfen.');
    if (row.vat_rate == null || String(row.vat_rate).trim() === '' || !Number.isFinite(Number(row.vat_rate)) || Number(row.vat_rate) < 0)
      issues.push('Steuersatz in Position ' + (index + 1) + ' fehlt oder ist ungültig.');
    else if (Number(row.vat_rate) === 0)
      issues.push('Steuerkategorie für Position ' + (index + 1) + ' mit 0 % vor dem Export klären.');
    for (const key of Object.keys(totals)) totals[key] += cents(row[key]);
    if (cents(row.net_total) + cents(row.vat_total) !== cents(row.gross_total))
      issues.push('Netto, Steuer und Brutto in Position ' + (index + 1) + ' prüfen.');
  }
  if (Object.keys(totals).some(key => totals[key] !== cents(invoice[key])))
    issues.push('Die Positionssummen stimmen mit den gespeicherten Rechnungssummen nicht überein.');
  return issues;
}
