import { companyLogo, makeCompanyInvoicePdf } from './companyInvoicePdf.js';

async function readAsset(path) {
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error('Logo oder Schrift für den Rechnungsdownload konnte nicht geladen werden.');
  return await response.arrayBuffer();
}

export async function downloadCompanyInvoice(invoice, items) {
  const [{ InvoiceService }, fontBytes, logoBytes] = await Promise.all([
    import('virtual:company-invoice-engine'),
    readAsset('fonts/LiberationSans-Regular.ttf'),
    readAsset(companyLogo(invoice.issuer_snapshot))
  ]);
  const bytes = await makeCompanyInvoicePdf(invoice, items, { InvoiceService, fontBytes, logoBytes });
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  link.href = url;
  link.download = invoice.invoice_number.replace(/[^\p{L}\p{N}_.-]/gu, '_') + '-ZUGFeRD.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
