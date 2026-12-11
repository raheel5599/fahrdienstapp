import {userMessage} from '../lib/errors.js';
import {companyInvoiceIssues} from '../lib/companyInvoiceCheck.js';
import {prepareCompanyInvoice} from '../lib/companyInvoiceData.js';
import ClientEditor from './ClientEditor.jsx';
import {medicalBrand,taxiBrand} from '../../supabase/functions/_shared/rideCategories.js';
import PatientPaymentDialog from './PatientPaymentDialog.jsx';
import {ownShareInvoice} from '../lib/patientReminders.js';
import PatientReminderManagement from './PatientReminderManagement.jsx';
import InvoiceCorrectionDialog from './InvoiceCorrectionDialog.jsx';
import React,{useEffect,useState}from'react';import{CheckCircle2,FileText,Plus,Save,X}from'lucide-react';import{createInvoice,setInvoiceStatus}from'../data/finance.js';import{renderInvoice}from'../lib/printFinanceDocuments.js';import DocumentPreview from './DocumentPreview.jsx';
const euro=n=>Number(n||0).toLocaleString('de-DE',{style:'currency',currency:'EUR'});const d=v=>v?new Date(v+'T12:00:00').toLocaleDateString('de-DE'):'—';
export default function InvoiceManagement({initialView='invoices',data,clients,contracts,billingCases=[],onBillingRefresh,onOpenBilling,correctionApi,patientPaymentApi,paymentApi=setInvoiceStatus,onClientsRefresh,canSendEpost=false}){const[ownPayment,setOwnPayment]=useState(null);const[view,setView]=useState(initialView);const[paymentTarget,setPaymentTarget]=useState(null);const[paymentBusy,setPaymentBusy]=useState(false);const[correction,setCorrection]=useState(null);const[notice,setNotice]=useState('');const[preview,setPreview]=useState(null);const[pendingPreview,setPendingPreview]=useState(null);const[modal,setModal]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');const[items,setItems]=useState([{description:'Krankenfahrt',quantity:1,unit:'Fahrt',unitGross:'0',vatRate:'0'}]);
const [editingClient,setEditingClient]=useState(false);
const [customerId,setCustomerId]=useState('');
const [createdClients,setCreatedClients]=useState([]);
const availableClients=[...clients,...createdClients.filter(created=>!clients.some(client=>client.id===created.id))];
function openInvoice(){
 setError('');
 setCustomerId('');
 setModal(true);
}
function customerSaved(message,customer){
 setCreatedClients(list=>[...list,customer]);
 setCustomerId(customer.id);
 setEditingClient(false);
 onClientsRefresh?.();
}
useEffect(()=>{if(pendingPreview){const invoice=data.invoices.find(x=>x.id===pendingPreview);if(invoice){setPreview(invoice);setPendingPreview(null);}}},[pendingPreview,data.invoices]);
async function submit(e){e.preventDefault();setSaving(true);setError('');const f=Object.fromEntries(new FormData(e.currentTarget).entries());const r=await createInvoice({...f,payerType:f.payerType,items});setSaving(false);if(!r.ok){setError(r.message);return;}setModal(false);setPendingPreview(r.data?.id||null);setItems([{description:'Krankenfahrt',quantity:1,unit:'Fahrt',unitGross:'0',vatRate:'0'}]);await data.refresh();}
async function status(e){e.preventDefault();setPaymentBusy(true);setError('');try{const r=await paymentApi(paymentTarget.id,'paid');if(!r.ok)throw Error(r.message);await Promise.all([data.refresh(),onBillingRefresh?.()]);setPaymentTarget(null);}catch(e){setError(userMessage(e,'Zahlung konnte nicht erfasst werden.'))}finally{setPaymentBusy(false)}}
async function corrected(result,mode){setCorrection(null);await Promise.all([data.refresh(),onBillingRefresh?.()]);setNotice(mode==='cancel'?'Stornobeleg erstellt. Verknüpfte Fahrten erneut unter Abrechnungen prüfen.':mode==='refund'?'Rückzahlung erfasst.':'Ersatzrechnung erstellt.');if(mode!=='refund')setPendingPreview(result.id||null);}
const companyIds = new Set(availableClients.filter(client => client.customerType === 'company').map(client => client.id));
const invoices=data.invoices.map(i=>({...i,...data.invoiceBalances?.find(b=>b.id===i.id),...data.patientBalances?.find(b=>b.id===i.id)}));
return <section><div className="batch-toolbar"><button className={view==='invoices'?'primary-button':'secondary-button'} onClick={()=>setView('invoices')}>Alle Rechnungen</button><button className={view==='reminders'?'primary-button':'secondary-button'} onClick={()=>setView('reminders')}>Fälligkeiten & Erinnerungen</button></div>{view==='reminders'?<PatientReminderManagement data={data}/>:<><div className="module-toolbar"><div><h2>Rechnungen</h2><p className="module-subtitle">Kassen- und Privatrechnungen mit fortlaufender Rechnungsnummer.</p></div><div className="heading-actions invoice-toolbar-actions">
<button className="primary-button" onClick={openInvoice}><Plus size={17}/> Rechnung erstellen</button>
</div></div>{error&&<div className="users-error">{error}</div>}{notice&&<p role="status" className="users-notice">{notice}</p>}<div className="finance-table"><div className="finance-row finance-head"><span>Nummer</span><span>Empfänger</span><span>Datum</span><span>Betrag</span><span>Status</span><span/></div>{invoices.map(i=><div className="finance-row" data-invoice-id={i.id} key={i.id}><strong data-label="Nummer">{i.invoice_number||'Entwurf'}<small className="invoice-reference">{i.document_type==='cancellation'?'Stornobeleg':i.private_billing_month?'Private Monatsrechnung':i.own_share_month?'Monatliche Eigenanteilsrechnung':i.own_share_case_id?'Eigenanteilsrechnung':i.replaces_invoice_id?'Ersatzrechnung':''}{i.reference_invoice_number?' · Bezug '+i.reference_invoice_number:''}</small></strong><span data-label="Empfänger">{i.payer_name}</span><span data-label="Datum">{d(i.issue_date)}</span><b data-label="Betrag">{euro(i.gross_total)}{i.status==='open'&&Number(i.credited_amount)>0&&<small className="invoice-reference">Eingang {euro(i.credited_amount)} · offen {euro(i.open_amount)}</small>}</b><span data-label="Status" className={'doc-status '+i.status}>{i.document_type==='cancellation'?(i.refund_status==='due'?'Rückzahlung offen':i.refund_status==='refunded'?'Zurückgezahlt':'Ausgestellt'):i.status==='open'?(Number(i.credited_amount)>0?'Teilzahlung':'Offen'):i.status==='paid'?'Bezahlt':i.status==='cancelled'?'Storniert':'Entwurf'}</span><span className="doc-actions">{i.payer_type==='private' && companyIds.has(i.customer_id) && i.document_type!=='cancellation' && ['open','paid'].includes(i.status) && <details>
<summary>ZUGFeRD-Rechnung</summary>
<CompanyInvoiceCheck invoice={i} items={data.invoiceItems || []}/>
</details>}<button className="text-button" onClick={()=>setPreview(i)}><FileText size={15}/> Vorschau</button>{i.document_type!=='cancellation'&&i.status==='open'&&<button className="text-button" onClick={()=>{setError('');if(ownShareInvoice(i))setOwnPayment(i);else if(i.submission_id)onOpenBilling?.('zad');else setPaymentTarget(i)}}><CheckCircle2 size={15}/> {ownShareInvoice(i)?'Zahlung erfassen':i.submission_id?'Zahlungsabgleich':'Bezahlt'}</button>}{ownShareInvoice(i)&&i.status!=='open'&&<button className="text-button" onClick={()=>setOwnPayment(i)}>Zahlungsverlauf</button>}{i.document_type!=='cancellation'&&['open','paid'].includes(i.status)&&<button className="text-button" onClick={()=>setCorrection({mode:'cancel',invoice:i})}>Stornieren</button>}{i.status==='cancelled'&&data.invoices.some(x=>x.reversal_of_id===i.id)&&!data.invoices.some(x=>x.replaces_invoice_id===i.id)&&(data.invoiceItems.some(x=>x.invoice_id===i.id&&x.trip_id)||billingCases.some(x=>x.last_cancelled_invoice_id===i.id)?<button className="text-button" onClick={()=>onOpenBilling?.()}>Abrechnung korrigieren</button>:<button className="text-button" onClick={()=>setCorrection({mode:'replace',invoice:i})}>Ersatzrechnung</button>)}{i.document_type==='cancellation'&&i.refund_status==='due'&&<button className="text-button" onClick={()=>setCorrection({mode:'refund',invoice:i})}>Rückzahlung erfassen</button>}</span></div>)}</div>{!data.loading&&!data.invoices.length&&<div className="module-empty"><FileText/><h3>Noch keine Rechnungen</h3><p>Erstelle Rechnungen für Privatkunden, Zuzahlungen oder Krankenkassen.</p></div>}
</>}{paymentTarget&&<div className="modal-layer"><button className="modal-backdrop" disabled={paymentBusy} onClick={()=>setPaymentTarget(null)}/><form role="dialog" aria-modal="true" aria-label="Rechnungszahlung erfassen" className="modal-card compact-modal billing-check-modal" onSubmit={status}><div className="modal-head"><h2>Zahlung erfassen</h2><button type="button" className="icon-button" aria-label="Schließen" disabled={paymentBusy} onClick={()=>setPaymentTarget(null)}><X/></button></div><p>{paymentTarget.invoice_number} · {paymentTarget.payer_name} · <strong>{euro(paymentTarget.gross_total)}</strong></p><label className="refund-confirmation"><input type="checkbox" required disabled={paymentBusy}/>Der vollständige Rechnungsbetrag ist tatsächlich eingegangen.</label>{(paymentTarget.own_share_case_id||paymentTarget.own_share_month)&&<p>Die Zahlung wird allen Eigenanteilen dieser Patientenrechnung zugeordnet.</p>}{error&&<div className="users-error" role="alert">{error}</div>}<div className="modal-actions"><span/><button type="button" className="secondary-button" disabled={paymentBusy} onClick={()=>setPaymentTarget(null)}>Abbrechen</button><button className="primary-button" disabled={paymentBusy}>{paymentBusy?'Speichert …':'Zahlung bestätigen'}</button></div></form></div>}
{ownPayment&&<PatientPaymentDialog invoice={ownPayment} api={patientPaymentApi} onClose={()=>setOwnPayment(null)} onChanged={async()=>{await Promise.all([data.refresh(),onBillingRefresh?.()])}}/>}
{correction&&<InvoiceCorrectionDialog invoice={correction.invoice} items={data.invoiceItems} mode={correction.mode} onClose={()=>setCorrection(null)} onSaved={corrected} api={correctionApi}/>}
{preview&&<DocumentPreview invoiceForPost={preview} canSendEpost={canSendEpost} postalHtml={!canSendEpost&&renderInvoice(preview,data.invoiceItems,{postal:true})} title={`${preview.document_type==='cancellation'?'Stornobeleg':'Rechnung'} ${preview.invoice_number||"Entwurf"}`} html={renderInvoice(preview,data.invoiceItems)} onClose={()=>setPreview(null)}/>}
{modal&&<div className="modal-layer" style={editingClient?{display:'none'}:undefined}><button className="modal-backdrop" aria-label="Rechnung schließen" onClick={()=>setModal(false)}/><form role="dialog" aria-modal="true" aria-label="Neue Rechnung" className="modal-card finance-modal" onSubmit={submit}><div className="modal-head"><div><p className="eyebrow">ABRECHNUNG</p><h2>Neue Rechnung</h2></div><button type="button" className="icon-button" onClick={()=>setModal(false)}><X/></button></div><div className="form-grid"><div className="invoice-customer-field">
<label><span>Kunde / Firma</span><select name="customerId" value={customerId} onChange={event=>setCustomerId(event.target.value)}><option value="">Ohne Kundenakte</option>{availableClients.map(c=><option value={c.id} key={c.id}>{c.fullName||[c.firstName,c.lastName].filter(Boolean).join(' ')}{c.customerType==='company'?' · Firma':''}</option>)}</select></label>
</div><label><span>Rechnung an</span><select name="payerType"><option value="private">Kunde / Firma (Selbstzahler)</option><option value="insurer">Krankenkasse</option><option value="other">Sonstiger Kostenträger</option></select></label><div className="wide"><button type="button" className="secondary-button" disabled={saving} onClick={()=>setEditingClient(true)}><Plus size={16}/> Kunde oder Firma anlegen</button></div><label><span>Fahrtbereich</span><select name="invoiceBrand"><option value="medical">{medicalBrand}</option><option value="taxi">{taxiBrand}</option></select></label><label><span>Krankenkasse</span><select name="insurerId"><option value="">—</option>{contracts.insurers.map(i=><option value={i.id} key={i.id}>{i.short_name||i.name}</option>)}</select></label><label><span>Empfängeranschrift (falls manuell)</span><input name="payerAddress" maxLength={300}/></label><label><span>Kundenname (ohne Kundenakte)</span><input name="customerName" maxLength={180}/></label><label><span>Kundenanschrift (ohne Kundenakte)</span><input name="customerAddress" maxLength={300}/></label><label><span>Empfänger (falls manuell)</span><input name="payerName"/></label><label><span>Leistungsbereich (Kassenvertrag)</span><select name="serviceType"><option value="standard">Sitzende Krankenfahrt</option><option value="wheelchair">Rollstuhlfahrt</option></select></label><label><span>Leistungsdatum</span><input type="date" name="serviceDate" defaultValue={new Date().toLocaleDateString("en-CA")}/></label><label><span>Rechnungsdatum</span><input type="date" name="issueDate" defaultValue={new Date().toISOString().slice(0,10)}/></label><label><span>Fällig am</span><input type="date" name="dueDate"/></label></div><div className="invoice-editor"><div className="invoice-editor-head"><b>Rechnungspositionen</b><button type="button" className="text-button" onClick={()=>setItems(v=>[...v,{description:'',quantity:1,unit:'Fahrt',unitGross:'0',vatRate:'0'}])}><Plus size={15}/> Position</button></div>{items.map((it,idx)=><div className="invoice-item-edit" key={idx}><input placeholder="Leistung / Fahrt" value={it.description} onChange={e=>setItems(v=>v.map((x,n)=>n===idx?{...x,description:e.target.value}:x))}/><input type="number" min=".01" step=".01" value={it.quantity} onChange={e=>setItems(v=>v.map((x,n)=>n===idx?{...x,quantity:e.target.value}:x))}/><input type="number" min="0" step=".01" value={it.unitGross} onChange={e=>setItems(v=>v.map((x,n)=>n===idx?{...x,unitGross:e.target.value}:x))}/><select value={it.vatRate} onChange={e=>setItems(v=>v.map((x,n)=>n===idx?{...x,vatRate:e.target.value}:x))}><option value="0">0 %</option><option value="7">7 %</option><option value="19">19 %</option></select></div>)}</div><label className="wide finance-note"><span>Notiz</span><textarea name="notes" rows="2"/></label>{error&&<div className="users-error">{error}</div>}<div className="modal-actions"><span/><button type="button" className="secondary-button" onClick={()=>setModal(false)}>Abbrechen</button><button className="primary-button" disabled={saving}><Save size={17}/>{saving?'Speichert …':'Rechnung erstellen'}</button></div></form></div>}
{editingClient&&<ClientEditor onClose={()=>setEditingClient(false)} onSaved={customerSaved}/>}
</section>}

function CompanyInvoiceCheck({invoice, items}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const issues = companyInvoiceIssues(invoice, items);
  if (!issues.length) {
    try {
      prepareCompanyInvoice(invoice, items);
    } catch (error) {
      issues.push(userMessage(error));
    }
  }

  async function download() {
    setBusy(true);
    setError('');
    try {
      const {downloadCompanyInvoice} = await import('../lib/companyInvoiceDownload.js');
      await downloadCompanyInvoice(invoice, items);
    } catch (error) {
      setError(userMessage(error,'Die ZUGFeRD-Rechnung konnte nicht erstellt werden.'));
    } finally {
      setBusy(false);
    }
  }

  if (issues.length) return <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>;

  return <>
    <button type="button" className="text-button" disabled={busy} onClick={download}>
      {busy ? 'Erstellt PDF …' : 'ZUGFeRD-PDF herunterladen'}
    </button>
    {error && <p role="alert">{error}</p>}
  </>;
}
