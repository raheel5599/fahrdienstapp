import { PDFDocument, rgb } from '@cantoo/pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { taxiBrand } from '../../supabase/functions/_shared/rideCategories.js';
import { prepareCompanyInvoice } from './companyInvoiceData.js';

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 8 });
const date = value => value?.split('-').reverse().join('.');
const gold = rgb(0.61, 0.39, 0.03);
const pageSize = [595.28, 841.89];
const margin = 44;

export function companyLogo(issuer) {
  return issuer.trade_name === taxiBrand
    ? 'tariq-taxizentrale-logo.png'
    : 'tariq-krankenfahrdienst-logo.png';
}

export async function makeCompanyInvoicePdf(invoice, items, { InvoiceService, fontBytes, logoBytes }) {
  const { xmlData, rows, paid, due, address } = prepareCompanyInvoice(invoice, items);
  const issuer = invoice.issuer_snapshot;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes);
  const logo = await pdf.embedPng(logoBytes);
  let page;
  let y;

  function newPage() {
    page = pdf.addPage(pageSize);
    y = pageSize[1] - margin;
    page.drawText(String(pdf.getPageCount()), { x: 542, y: 25, size: 9, font });
  }

  function line(value, { size = 10, x = margin, color, maxWidth = pageSize[0] - x - margin } = {}) {
    for (const paragraph of String(value).split(/\r?\n/)) {
      let segment = '';
      for (const word of paragraph.split(/\s+/)) {
        const joined = segment ? segment + ' ' + word : word;
        if (segment && font.widthOfTextAtSize(joined, size) > maxWidth) {
          draw(segment);
          segment = word;
        } else {
          segment = joined;
        }
        while (font.widthOfTextAtSize(segment, size) > maxWidth) {
          const chars = Array.from(segment);
          let end = 1;
          while (end < chars.length && font.widthOfTextAtSize(chars.slice(0, end + 1).join(''), size) <= maxWidth) end++;
          draw(chars.slice(0, end).join(''));
          segment = chars.slice(end).join('');
        }
      }
      draw(segment);
    }

    function draw(text) {
      if (y < 55) newPage();
      page.drawText(text, { x, y, font, size, color });
      y -= size + 5;
    }
  }

  newPage();
  const logoSize = logo.scaleToFit(230, 75);
  page.drawImage(logo, { x: margin, y: y - logoSize.height, ...logoSize });
  y -= logoSize.height + 30;
  line('Rechnung ' + invoice.invoice_number, { size: 21, color: gold });
  line('Rechnungsdatum ' + date(invoice.issue_date));
  const month = invoice.private_billing_month;
  line(month ? 'Leistungsmonat ' + month.slice(5, 7) + '.' + month.slice(0, 4)
    : 'Leistungsdatum ' + date(invoice.service_date));
  if (invoice.due_date) line('Fällig am ' + date(invoice.due_date));
  if (invoice.reference_invoice_number) line('Bezug zu Rechnung ' + invoice.reference_invoice_number);
  y -= 13;
  line('Rechnungsempfänger', { color: gold });
  for (const part of address) line(part);
  y -= 12;
  line('Aussteller', { color: gold });
  line(issuer.company_name);
  line(issuer.street);
  line(issuer.postal_code + ' ' + issuer.city);
  if (issuer.tax_number) line('Steuernummer ' + issuer.tax_number);
  if (issuer.vat_id) line('USt-ID ' + issuer.vat_id);
  y -= 15;
  for (const [index, row] of rows.entries()) {
    if (y < 85) newPage();
    line((index + 1) + '. ' + row.description, { color: gold });
    line([number.format(row.quantity) + ' ' + (row.unit || 'Einheit'),
      'Netto ' + euro.format(row.net_total), number.format(row.vat_rate) + ' % MwSt.',
      'Brutto ' + euro.format(row.gross_total)].join('   ·   '));
    y -= 7;
  }
  if (y < 155) newPage();
  y -= 10;
  line('Netto ' + euro.format(invoice.net_total));
  line('MwSt. ' + euro.format(invoice.vat_total));
  line('Gesamtbetrag ' + euro.format(invoice.gross_total), { size: 14, color: gold });
  if (paid) line('Bereits bezahlt ' + euro.format(paid));
  line('Offener Betrag ' + euro.format(due));
  if (issuer.iban && Number(due) > 0) line('IBAN ' + issuer.iban);
  for (const note of [issuer.payment_note, issuer.tax_note, invoice.notes].filter(Boolean)) line(note);

  const buffer = await pdf.save();
  return new InvoiceService({ error() {}, warn() {} }).generate(xmlData, {
    format: 'Factur-X-EN16931',
    lang: 'de-de',
    pdf: { buffer, filename: 'rechnung.pdf', mimetype: 'application/pdf' }
  });
}
