import {medicalBrand,taxiBrand} from '../../supabase/functions/_shared/rideCategories.js';
import {reminderStageTitle} from './patientReminders.js';

const company={
  name:medicalBrand,
  region:'Florstadt · Reichelsheim · Wetterau',
  phone:'06031-6868187',
  logo:'/tariq-krankenfahrdienst-logo.png'
};
const euro=v=>Number(v||0).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const date=v=>v?new Date(v+'T12:00:00').toLocaleDateString('de-DE'):'—';
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));

const taxiInvoiceLogo='/tariq-taxizentrale-logo.png';

export function postalInvoiceAddress(invoice){
 const name=String(invoice.payer_name??'').trim();
 const address=String(invoice.payer_address??'').trim();
 const match=address.match(/^([\s\S]+?)[,\n]\s*(\d{5} [^,\r\n]+)(?:[,\n]\s*(?:Deutschland|Germany))?$/i);
 if(!name||/[\r\n]/.test(name)||!match)return null;
 const lines=[name,...match[1].split(/\r?\n|,/).map(line=>line.trim()).filter(Boolean),match[2].trim()];
 return lines.length>=3&&lines.length<=5?lines:null;
}

function shell(title,body,profile,{postalHeader='',isTaxi=profile?.trade_name===taxiBrand}={}){
 const brand=isTaxi?taxiBrand:medicalBrand;
 const issuer=profile?{name:profile.company_name,region:[profile.owner_name,profile.street,[profile.postal_code,profile.city].filter(Boolean).join(' '),profile.country].filter(Boolean).join(' · '),phone:profile.phone,logo:isTaxi?taxiInvoiceLogo:company.logo}:{...company,name:brand,logo:isTaxi?taxiInvoiceLogo:company.logo};
 const details=profile?[['IK',profile.ik_number],['Steuernummer',profile.tax_number],['USt-ID',profile.vat_id],['Bank',profile.bank_name],['IBAN',profile.iban],['BIC',profile.bic],['E-Mail',profile.email],['Web',profile.website]].filter(x=>x[1]).map(([label,value])=>`${esc(label)}: ${esc(value)}`).join('<br>'):'';

 return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
 @page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#17191c;background:#fff;font-size:11px}.doc{max-width:820px;margin:auto}.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #c48a19;padding-bottom:14px;margin-bottom:28px}.logo{width:245px;max-height:92px;object-fit:contain;object-position:left top}.company{text-align:right;color:#5f646c;line-height:1.55}.company b{display:block;color:#16181b;font-size:12px}.gold{color:#a96f08}.title-row{display:flex;justify-content:space-between;gap:25px;align-items:flex-start;margin-bottom:24px}.title-row h1{font-size:28px;margin:0 0 6px;letter-spacing:-.6px}.title-row p{margin:0;color:#737981}.doc-meta{min-width:245px;border:1px solid #e2e4e7;border-radius:10px;overflow:hidden}.doc-meta div{display:grid;grid-template-columns:105px 1fr;padding:8px 10px;border-top:1px solid #eee}.doc-meta div:first-child{border-top:0}.doc-meta span{color:#7b8087}.doc-meta b{text-align:right}.parties{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:22px}.box{border:1px solid #e2e4e7;border-radius:10px;padding:13px;min-height:96px}.box small{display:block;color:#a96f08;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:7px}.box strong{display:block;font-size:13px;margin-bottom:4px}.box p{margin:2px 0;color:#4f555c;line-height:1.45}.items{width:100%;border-collapse:collapse;margin:14px 0 18px}.items th{background:#101214;color:#fff;text-align:left;padding:9px 8px;font-size:9px;text-transform:uppercase;letter-spacing:.4px}.items td:first-child{overflow-wrap:anywhere}.items thead{display:table-header-group}.items tr{break-inside:avoid}.items td{padding:10px 8px;border-bottom:1px solid #e8eaec;vertical-align:top}.items .num{text-align:right;white-space:nowrap}.items.own-items th:first-child{width:65%}.totals{margin-left:auto;width:300px}.totals div{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #eee}.totals .gross{font-size:15px;font-weight:800;border-top:2px solid #c48a19;border-bottom:0;padding-top:10px}.note{margin-top:24px;padding:12px 14px;background:#f7f8f9;border-left:3px solid #c48a19;line-height:1.5}.receipt-hero{border:1px solid #e1e3e6;border-radius:14px;padding:20px;margin:14px 0 18px;background:#fafafa}.receipt-amount{font-size:34px;font-weight:800;margin:8px 0;color:#111}.receipt-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.receipt-grid div{border:1px solid #e5e6e8;border-radius:9px;padding:10px;background:#fff}.receipt-grid span{display:block;color:#7a8088;font-size:9px;text-transform:uppercase;margin-bottom:4px}.receipt-grid b{font-size:11px}.route{margin-top:14px;border:1px solid #e5e6e8;border-radius:10px;padding:12px}.route p{margin:4px 0}.route b{display:inline-block;width:42px;color:#a96f08}.sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:44px}.sign div{border-top:1px solid #73777c;padding-top:7px;color:#777}.footer{margin-top:38px;padding-top:11px;border-top:1px solid #ddd;color:#777;font-size:9px;display:flex;justify-content:space-between}.badge{display:inline-block;border-radius:999px;padding:5px 8px;font-size:9px;font-weight:700;background:#fff3d7;color:#8d6203}.paid{background:#eaf7ee;color:#15743c}@media screen{body{padding:22px}.doc{max-width:820px}}@media screen and (max-width:650px){body{padding:12px;font-size:10px;overflow-wrap:anywhere}.top{gap:8px}.company{min-width:0}.items{table-layout:fixed}.items th:first-child{width:32%}.logo{width:145px}.company{font-size:9px}.title-row,.parties{display:grid;grid-template-columns:1fr}.doc-meta{min-width:0}.items th,.items td{padding:7px 3px;font-size:9px}.items .num{white-space:normal}.totals{width:min(300px,100%)}.footer{gap:10px;flex-wrap:wrap}}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}

 ${postalHeader?`
 .postal-letterhead{position:relative;min-height:91mm;break-inside:avoid}
 .postal-letterhead .top{margin-bottom:0}
 .postal-address{position:absolute;left:11mm;top:55mm;width:75mm;height:20mm;font:10pt/4mm Arial,Helvetica,sans-serif;color:#000;white-space:nowrap}
 .postal-marker{position:absolute;left:11mm;top:79mm;font:10pt Arial,Helvetica,sans-serif;color:#000}
 @media screen{.postal-letterhead{min-height:310px}.postal-address{left:0;top:180px;width:min(75mm,100%)}.postal-marker{left:0;top:271px}}
 `:''}
 </style></head><body><div class="doc${postalHeader?' postal-document':''}">${postalHeader?'<div class="postal-letterhead">':''}<div class="top"><img class="logo" src="${esc(issuer.logo)}" alt="${esc(brand)}"><div class="company"><b>${esc(issuer.name)}</b>${profile?.trade_name&&profile.trade_name!==issuer.name?esc(profile.trade_name)+'<br>':''}${esc(issuer.region)}<br>${issuer.phone?`Tel. ${esc(issuer.phone)}`:''}</div></div>${postalHeader?postalHeader+'</div>':''}${body}<div class="footer"><span>${esc(issuer.name)} · ${esc(issuer.region)}</span><span>${details||esc(issuer.phone)}</span></div></div></body></html>`;
}
export function renderInvoice(invoice,items=[],{postal=false,testPrint=false}={}){
 const isTaxi=invoice.issuer_snapshot?.trade_name===taxiBrand;
 const address=postal?postalInvoiceAddress(invoice):null;
 if(postal&&!address)return '';
 const postalHeader=address?`<div class="postal-window"><div class="postal-address">${address.map(line=>`<div>${esc(line)}</div>`).join('')}</div>${testPrint?'<div class="postal-marker">[[Testdruck]]</div>':''}</div>`:'';
 const cancellation=invoice.document_type==='cancellation';
 const ownShare=Boolean(invoice.own_share_case_id||invoice.own_share_month);
 const serviceMonth=invoice.private_billing_month||invoice.own_share_month;
 const monthLabel=serviceMonth?new Date(serviceMonth+'T12:00:00').toLocaleDateString('de-DE',{month:'long',year:'numeric'}):'';
 const rows=(items||[]).filter(x=>x.invoice_id===invoice.id);
 const body=`<div class="title-row"><div><h1>${cancellation?'Stornobeleg':ownShare?'Eigenanteilsrechnung':invoice.private_billing_month?'Monatsrechnung':'Rechnung'}</h1><p>${invoice.own_share_month?'Monatliche Patientenrechnung · '+monthLabel:ownShare?'Patientenrechnung · Eigener Anteil zur Krankenfahrt':invoice.private_billing_month?'Leistungsmonat '+monthLabel:`${isTaxi?taxiBrand:'Krankenfahrdienst'} · Abrechnung von Beförderungsleistungen`}</p></div><div class="doc-meta"><div><span>${cancellation?'Stornonr.':'Rechnungsnr.'}</span><b>${esc(invoice.invoice_number||'Entwurf')}</b></div><div><span>Datum</span><b>${date(invoice.issue_date)}</b></div><div><span>${serviceMonth?'Leistungsmonat':'Leistungsdatum'}</span><b>${monthLabel||date(invoice.service_date)}</b></div><div><span>Fällig</span><b>${date(invoice.due_date)}</b></div><div><span>Status</span><b>${'<span class="badge '+(invoice.status==='paid'?'paid':'')+'">'+(cancellation?'Ausgestellt':({paid:'Bezahlt',cancelled:'Storniert',draft:'Entwurf',open:'Offen'}[invoice.status]||'Entwurf'))+'</span>'}</b></div></div></div>
 ${invoice.reference_invoice_number?`<div class="note"><b>${cancellation?'Storno zu Rechnung':'Ersatz für Rechnung'} ${esc(invoice.reference_invoice_number)}</b>${cancellation?`<br>Stornogrund: ${esc(invoice.cancellation_reason||invoice.notes)}`:''}</div>`:''}
 <div class="parties"><div class="box"><small>Rechnungsempfänger</small><strong>${esc(invoice.payer_name)}</strong><p>${esc(invoice.payer_address||'')}</p></div><div class="box"><small>Patient / Kunde</small><strong>${esc(invoice.customer_name||'—')}</strong><p>${esc(invoice.customer_address||'')}</p></div></div>
 <table class="items ${ownShare?'own-items':''}"><thead><tr>${ownShare?'<th>Leistung</th><th class="num">Menge</th><th class="num">Betrag</th>':'<th>Leistung</th><th class="num">Menge</th><th>Einheit</th><th class="num">Einzelpreis</th><th class="num">MwSt.</th><th class="num">Gesamt</th>'}</tr></thead><tbody>${rows.length?rows.map(x=>ownShare?`<tr><td>${esc(x.description)}</td><td class="num">${esc(x.quantity)} ${esc(x.unit)}</td><td class="num"><b>${euro(x.gross_total)}</b></td></tr>`:`<tr><td>${esc(x.description)}</td><td class="num">${esc(x.quantity)}</td><td>${esc(x.unit)}</td><td class="num">${euro(x.unit_gross)}</td><td class="num">${esc(x.vat_rate)} %</td><td class="num"><b>${euro(x.gross_total)}</b></td></tr>`).join(''):`<tr><td colspan="${ownShare?3:6}">Keine Positionsdaten geladen.</td></tr>`}</tbody></table>
 <div class="totals"><div><span>Netto</span><b>${euro(invoice.net_total)}</b></div><div><span>MwSt.</span><b>${euro(invoice.vat_total)}</b></div><div class="gross"><span>Gesamtbetrag</span><b>${euro(invoice.gross_total)}</b></div></div>
 ${invoice.notes?`<div class="note"><b>Hinweis</b><br>${esc(invoice.notes)}</div>`:''}`;
 return shell(invoice.invoice_number||'Rechnung',body+(!cancellation&&invoice.issuer_snapshot?.payment_note?`<div class="note">${esc(invoice.issuer_snapshot.payment_note)}</div>`:'')+(invoice.issuer_snapshot?.tax_note?`<p>${esc(invoice.issuer_snapshot.tax_note)}</p>`:''),invoice.issuer_snapshot,{postalHeader,isTaxi});
}
export function renderInvoiceTemplate(profile,{issueDate=new Date().toISOString().slice(0,10),testPrint=false}={}){
 const recipient=testPrint
   ? {payer_name:'Deutsche Post AG',payer_address:'Charles-de-Gaulle-Straße 20, 53113 Bonn'}
   : {payer_name:'Musterempfänger',payer_address:'Musterstraße 1, 12345 Musterstadt'};
 return renderInvoice({
   id:'sample',invoice_number:'MUSTER – kein Zahlungsbeleg',status:'draft',
   issue_date:issueDate,service_date:issueDate,...recipient,customer_name:'Musterpatient',
   net_total:100,vat_total:0,gross_total:100,issuer_snapshot:profile
 },[{invoice_id:'sample',description:'Musterfahrt',quantity:1,unit:'Fahrt',unit_gross:100,vat_rate:0,gross_total:100}],
 {postal:testPrint,testPrint});
}

export function renderReceipt(receipt){
 const type={own_share:'Eigener Anteil',city_trip:'Stadtfahrt',airport_trip:'Flughafenfahrt',courier_trip:'Kurierfahrt'}[receipt.receipt_type]||receipt.purpose||'Quittung';
 const payment=receipt.payment_method==='card'?'Karte':'Bar';
 const body=`<div class="title-row"><div><h1>${receipt.cancelled_at?'Stornierte Quittung':'Quittung'}</h1><p>Zahlungsbeleg · ${esc(type)}</p></div><div class="doc-meta"><div><span>Quittungsnr.</span><b>${esc(receipt.receipt_number||'—')}</b></div><div><span>Datum</span><b>${date(receipt.payment_date)}</b></div><div><span>Bezahlung</span><b>${esc(payment)}</b></div></div></div>
 <div class="receipt-hero"><small class="gold">Betrag erhalten</small><div class="receipt-amount">${euro(receipt.amount)}</div><div class="receipt-grid"><div><span>Erhalten von</span><b>${esc(receipt.received_from)}</b></div><div><span>Für</span><b>${esc(type)}</b></div><div><span>Konzessionsnummer</span><b>${esc(receipt.concession_number||'—')}</b></div><div><span>Zahlungsart</span><b>${esc(payment)}</b></div></div>${(receipt.from_address||receipt.to_address)?`<div class="route"><p><b>Von</b> ${esc(receipt.from_address||'—')}</p><p><b>Nach</b> ${esc(receipt.to_address||'—')}</p></div>`:''}</div>
 ${receipt.cancelled_at
   ? `<p class="note"><b>Storniert</b>${receipt.cancellation_reason?' · '+esc(receipt.cancellation_reason):''}</p>`
   : '<p>Der oben genannte Betrag wurde für die angegebene Leistung erhalten.</p><div class="sign"><div>Ort, Datum</div><div>Unterschrift / Stempel</div></div>'}`;
 return shell(receipt.receipt_number||'Quittung',body,receipt.issuer_snapshot);
}
export function renderPatientReminder(reminder){
 const title=reminderStageTitle(reminder.stage),i=reminder.invoice_snapshot,remaining=reminder.open_amount??i.gross_total,credited=reminder.credited_amount??0;
 return shell(`${title} ${i.invoice_number}`,`<div class="title-row"><div><h1>${esc(title)}</h1><p>Eigenanteilsrechnung · ${reminder.settings_snapshot?'Schreiben':'Erinnerung'} ${esc(reminder.reminder_number)}</p></div><div class="doc-meta"><div><span>Rechnungsnr.</span><b>${esc(i.invoice_number)}</b></div><div><span>Schreiben vom</span><b>${date(reminder.letter_date)}</b></div><div><span>Zahlung bis</span><b>${date(reminder.deadline)}</b></div></div></div><div class="parties"><div class="box"><small>Empfänger</small><strong>${esc(i.payer_name)}</strong><p>${esc(i.payer_address)}</p></div><div class="box"><small>Rechnung</small><p>Rechnungsdatum: ${date(i.issue_date)}</p><p>Ursprünglich fällig: ${date(i.due_date)}</p></div></div><p>Sehr geehrte Damen und Herren,</p><p style="line-height:1.7;white-space:pre-wrap">${esc(reminder.message)}</p><div class="totals"><div><span>Ursprüngliche Rechnung</span><b>${euro(i.gross_total)}</b></div><div><span>Bereits erhalten</span><b>${euro(credited)}</b></div><div><span>Offener Restbetrag</span><b>${euro(remaining)}</b></div><div><span>Gebühren / Zinsen</span><b>${euro(0)}</b></div><div class="gross"><span>Zu zahlen</span><b>${euro(remaining)}</b></div></div><div class="note"><b>Überweisung</b><br>Empfänger: ${esc(i.issuer_snapshot.company_name)}<br>IBAN: ${esc(i.issuer_snapshot.iban)}${i.issuer_snapshot.bic?'<br>BIC: '+esc(i.issuer_snapshot.bic):''}<br>Verwendungszweck: ${esc(i.invoice_number)}</div><p style="margin-top:24px">Mit freundlichen Grüßen<br>${esc(i.issuer_snapshot.company_name)}</p>`,i.issuer_snapshot);
}
