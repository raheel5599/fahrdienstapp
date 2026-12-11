import { companyInvoiceIssues } from './companyInvoiceCheck.js';
import { postalInvoiceAddress } from './printFinanceDocuments.js';

const amount = value => Number(value).toFixed(2);
const taxCategory = rate => ({
  'cbc:ID': 'S',
  'cbc:Percent': String(rate),
  'cac:TaxScheme': { 'cbc:ID': 'VAT' }
});

function party(name, street, postalCode, city) {
  return {
    'cac:PartyLegalEntity': { 'cbc:RegistrationName': name },
    'cac:PostalAddress': {
      'cbc:StreetName': street,
      'cbc:PostalZone': postalCode,
      'cbc:CityName': city,
      'cac:Country': { 'cbc:IdentificationCode': 'DE' }
    }
  };
}

export function prepareCompanyInvoice(invoice, items) {
  const issues = companyInvoiceIssues(invoice, items);
  if (issues.length) throw new Error(issues[0]);

  const address = postalInvoiceAddress(invoice);
  const issuer = invoice.issuer_snapshot;
  if (!address || !/^(DE|Deutschland|Germany)$/i.test((issuer.country || 'DE').trim()))
    throw new Error('Für den Export wird eine deutsche Rechnungsanschrift mit Straße, PLZ und Ort benötigt.');
  if (invoice.currency && invoice.currency !== 'EUR')
    throw new Error('Der ZUGFeRD-Export unterstützt Rechnungen in Euro.');

  const rows = items.filter(item => item.invoice_id === invoice.id);
  const seller = party(issuer.company_name, issuer.street, issuer.postal_code, issuer.city);
  if (/^\d{9}$/.test(issuer.ik_number?.trim() || '')) {
    seller['cac:PartyIdentification'] = [{ 'cbc:ID': issuer.ik_number.trim() }];
  } else if (!issuer.vat_id?.trim()) {
    throw new Error('Im Rechnungsstand fehlt die USt-ID oder das Institutionskennzeichen zur Identifikation des Ausstellers.');
  }
  seller['cac:PartyTaxScheme'] = [
    [issuer.vat_id, 'VAT'], [issuer.tax_number, 'FC']
  ].filter(([value]) => value?.trim()).map(([value, scheme]) => ({
    'cbc:CompanyID': value.trim(),
    'cac:TaxScheme': { 'cbc:ID': scheme }
  }));
  const [postalCode, ...city] = address.at(-1).split(' ');
  const buyer = party(address[0], address.slice(1, -1).join(', '), postalCode, city.join(' '));
  const taxGroups = new Map();
  for (const row of rows) {
    const rate = Number(row.vat_rate);
    const group = taxGroups.get(rate) || { netCents: 0, vatCents: 0 };
    group.netCents += Math.round(Number(row.net_total) * 100);
    group.vatCents += Math.round(Number(row.vat_total) * 100);
    taxGroups.set(rate, group);
  }

  for (const [rate, { netCents, vatCents }] of taxGroups) {
    if (Math.round(netCents * rate / 100) !== vatCents)
      throw new Error(`Die gespeicherte Steuer bei ${rate} % stimmt nicht mit der Steuer auf die Nettosumme dieser Positionen überein.`);
  }

  const gross = Number(invoice.gross_total);
  const paid = invoice.status === 'paid' ? gross : Number(invoice.credited_amount || 0);
  if (!Number.isFinite(paid) || paid < 0 || paid > gross)
    throw new Error('Der gespeicherte Zahlungseingang passt nicht zum Rechnungsbetrag.');
  const due = amount(gross - paid);
  if (Number(due) > 0 && !invoice.due_date && !issuer.payment_note?.trim())
    throw new Error('Für den offenen Betrag fehlt das Fälligkeitsdatum oder eine Zahlungsbedingung.');

  const month = invoice.private_billing_month;
  let servicePeriod;
  if (month) {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    servicePeriod = { 'cbc:StartDate': month.slice(0, 7) + '-01', 'cbc:EndDate': month.slice(0, 7) + '-' + lastDay };
  }
  const notes = [invoice.notes, issuer.tax_note].filter(value => value?.trim());
  const xmlData = { 'ubl:Invoice': {
    'cbc:ID': invoice.invoice_number,
    'cbc:IssueDate': invoice.issue_date,
    'cbc:DueDate': invoice.due_date || undefined,
    'cbc:InvoiceTypeCode': '380',
    'cbc:Note': notes.length ? notes.join('\n') : undefined,
    'cbc:DocumentCurrencyCode': 'EUR',
    'cac:Delivery': !month ? { 'cbc:ActualDeliveryDate': invoice.service_date } : undefined,
    'cac:InvoicePeriod': servicePeriod,
    'cac:BillingReference': invoice.reference_invoice_number ? [{
      'cac:InvoiceDocumentReference': { 'cbc:ID': invoice.reference_invoice_number }
    }] : undefined,
    'cac:AccountingSupplierParty': { 'cac:Party': seller },
    'cac:AccountingCustomerParty': { 'cac:Party': buyer },
    'cac:PaymentTerms': issuer.payment_note?.trim() ? { 'cbc:Note': issuer.payment_note } : undefined,
    'cac:PaymentMeans': issuer.iban?.trim() && Number(due) > 0 ? [{
      'cbc:PaymentMeansCode': '58',
      'cbc:PaymentID': invoice.invoice_number,
      'cac:PayeeFinancialAccount': { 'cbc:ID': issuer.iban.replace(/\s/g, '') }
    }] : undefined,
    'cac:TaxTotal': [{
      'cbc:TaxAmount': amount(invoice.vat_total),
      'cbc:TaxAmount@currencyID': 'EUR',
      'cac:TaxSubtotal': [...taxGroups].map(([rate, group]) => ({
        'cbc:TaxableAmount': amount(group.netCents / 100),
        'cbc:TaxableAmount@currencyID': 'EUR',
        'cbc:TaxAmount': amount(group.vatCents / 100),
        'cbc:TaxAmount@currencyID': 'EUR',
        'cac:TaxCategory': taxCategory(rate)
      }))
    }],
    'cac:LegalMonetaryTotal': {
      'cbc:LineExtensionAmount': amount(invoice.net_total),
      'cbc:LineExtensionAmount@currencyID': 'EUR',
      'cbc:TaxExclusiveAmount': amount(invoice.net_total),
      'cbc:TaxExclusiveAmount@currencyID': 'EUR',
      'cbc:TaxInclusiveAmount': amount(gross),
      'cbc:TaxInclusiveAmount@currencyID': 'EUR',
      'cbc:PrepaidAmount': paid ? amount(paid) : undefined,
      'cbc:PrepaidAmount@currencyID': paid ? 'EUR' : undefined,
      'cbc:PayableAmount': due,
      'cbc:PayableAmount@currencyID': 'EUR'
    },
    'cac:InvoiceLine': rows.map((row, index) => ({
      'cbc:ID': String(index + 1),
      'cbc:InvoicedQuantity': String(Number(row.quantity)),
      'cbc:InvoicedQuantity@unitCode': ({km:'KMT',min:'MIN',stunde:'HUR'})[row.unit?.trim().toLowerCase()] || 'C62',
      'cbc:LineExtensionAmount': amount(row.net_total),
      'cbc:LineExtensionAmount@currencyID': 'EUR',
      'cac:Item': {
        'cbc:Name': row.description,
        'cac:ClassifiedTaxCategory': taxCategory(Number(row.vat_rate))
      },
      'cac:Price': { 'cbc:PriceAmount': (Number(row.net_total) / Number(row.quantity)).toFixed(8), 'cbc:PriceAmount@currencyID': 'EUR' }
    }))
  }};
  return { xmlData: JSON.parse(JSON.stringify(xmlData)), rows, paid, due, address };
}
