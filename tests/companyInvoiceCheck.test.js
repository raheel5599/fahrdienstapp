import test from 'node:test';
import assert from 'node:assert/strict';
import { companyInvoiceIssues } from '../src/lib/companyInvoiceCheck.js';
const sums = {net_total:'10.00', vat_total:'0.70', gross_total:'10.70'};
const invoice = {id:'a', issuer_snapshot:{company_name:'Taxi',street:'Weg 1',postal_code:'12345',city:'Ort',tax_number:'Muster'},payer_name:'Firma',payer_address:'Weg 2, 12345 Ort',invoice_number:'RE-1',issue_date:'2026-12-01',service_date:'2026-12-01',...sums};
const item = {invoice_id:'a',description:'Fahrt',quantity:1,vat_rate:7,...sums};
test('prüft nur Positionen der Firmenrechnung', () => assert.deepEqual(companyInvoiceIssues(invoice,[item,{invoice_id:'b'}]),[]));
test('meldet fehlende Beträge und unklare Steuerkategorie', () => {
  const issues=companyInvoiceIssues(invoice,[{...item,vat_rate:0,net_total:null}]);
  assert.ok(issues.some(issue=>issue.includes('Steuerkategorie')));
  assert.ok(issues.some(issue=>issue.includes('Positionssummen')));
});

test('ZUGFeRD übernimmt die gespeicherten Beträge bei Teilzahlung', async () => {
  const {prepareCompanyInvoice} = await import('../src/lib/companyInvoiceData.js');
  const prepared = prepareCompanyInvoice({
    ...invoice,
    status: 'open',
    credited_amount: '2.30',
    due_date: '2026-12-14',
    issuer_snapshot: {...invoice.issuer_snapshot, vat_id:'DE123456789'}
  }, [item]);
  const data = prepared.xmlData['ubl:Invoice'];
  assert.equal(data['cac:LegalMonetaryTotal']['cbc:TaxInclusiveAmount'], '10.70');
  assert.equal(data['cac:LegalMonetaryTotal']['cbc:PrepaidAmount'], '2.30');
  assert.equal(data['cac:LegalMonetaryTotal']['cbc:PayableAmount'], '8.40');
  assert.equal(data['cac:InvoiceLine'][0]['cbc:LineExtensionAmount'], '10.00');
});
