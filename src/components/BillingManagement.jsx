import {inspectBillingDocuments} from '../data/submissions.js';
import {isTaxiTrip} from '../../supabase/functions/_shared/rideCategories.js';
import ContractBillingFields from './ContractBillingFields.jsx';
import {chooseContract,validOn,tripServiceType} from '../../supabase/functions/_shared/contracts.js';
import Kassenabrechnung from './Kassenabrechnung.jsx';
import BillingDocumentReview from './BillingDocumentReview.jsx';
import React,{useEffect,useMemo,useState} from 'react';
import {BadgeEuro,CheckCircle2,FileWarning,ReceiptText,RefreshCw,Save,X} from 'lucide-react';
import {createCaseInvoice,createOwnShareReceipt,createOwnShareInvoice,recalculateCase} from '../data/billing.js';
import {tariffUnits} from '../../supabase/functions/_shared/tariffs.js';
import DocumentPreview from './DocumentPreview.jsx';
import MonthlyPrivateBilling from './MonthlyPrivateBilling.jsx';
import {isMonthlyPrivate} from '../lib/monthlyPrivateBilling.js';
import MonthlyCopay from './MonthlyCopay.jsx';
import {renderInvoice,renderReceipt} from '../lib/printFinanceDocuments.js';
const actions={recalculate:recalculateCase,invoice:createCaseInvoice,receipt:createOwnShareReceipt,ownInvoice:createOwnShareInvoice};
const euro=v=>Number(v||0).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const status={review:'Prüfen',ready:'Bereit',invoiced:'Abgerechnet',completed:'Erledigt',blocked:'Gesperrt'};
function normalizeBillingView(view) {
 return ['zad','batch','dta302'].includes(view) ? 'ready' : view;
}

export default function BillingManagement({data,financeData,onFinanceRefresh,clients=[],trips=[],initialView='cases',api=actions,canSendEpost=false}){
 const [copayCheckout,setCopayCheckout]=useState(null), [copayPayment,setCopayPayment]=useState('open');
 const [ownInvoiceTarget,setOwnInvoiceTarget]=useState(null);
 const [view,setView]=useState(()=>normalizeBillingView(initialView));
 const [insurerFilter,setInsurerFilter]=useState('');
 useEffect(()=>{setView(normalizeBillingView(initialView))},[initialView]);
 const [documentChecks,setDocumentChecks]=useState(null);
 const [documentError,setDocumentError]=useState('');
 const [documentCase,setDocumentCase]=useState(null);
 const insuredCases=useMemo(()=>data.cases.filter(item=>item.payer_type==='insurer'),[data.cases]);
 useEffect(()=>{
  let active=true;
  setDocumentChecks(null);
  setDocumentError('');
  inspectBillingDocuments(insuredCases.map(item=>item.id))
   .then(rows=>{if(active)setDocumentChecks(Object.fromEntries(rows.map(row=>[row.caseId,row])));})
   .catch(error=>{if(active)setDocumentError(error.message);});
  return ()=>{active=false;};
 },[insuredCases,view]);
 function stageFor(item) {
  if(item.invoice_id){
   const invoice=financeData?.invoices?.find(row=>row.id===item.invoice_id);
   return invoice?.status==='paid'?'paid':'issued';
  }
  return item.billing_status==='ready'&&documentChecks?.[item.id]?.complete?'ready':'cases';
 }
 const showCases = ['cases','ready','private','issued','paid'].includes(view);
 const visibleCases = data.cases.filter(item => {
  if(view==='private') return item.payer_type==='private';
  if(item.payer_type==='private') return false;
  return stageFor(item)===view && (view!=='ready'||!insurerFilter||item.insurer_id===insurerFilter);
 });
 function openView(next) {
  setDocumentCase(null);
  setView(next);
 }
 function openDocuments(caseId) {
  setDocumentCase(caseId);
  setView('documents');
 }
 const[payerType,setPayerType]=useState('insurer'),[pendingPreview,setPendingPreview]=useState(null),[preview,setPreview]=useState(null),[receiptTarget,setReceiptTarget]=useState(null),[paymentMethod,setPaymentMethod]=useState('cash');
 useEffect(()=>{if(!pendingPreview||!financeData)return;const docs=pendingPreview.kind==='receipt'?financeData.receipts:financeData.invoices;const doc=docs?.find(x=>x.id===pendingPreview.id);if(doc){setPreview({kind:pendingPreview.kind,doc});setPendingPreview(null)}},[pendingPreview,financeData]);
 const [billingContractId,setBillingContractId]=useState('');
 const [billingPosition,setBillingPosition]=useState('');
 const meterSelected=/^5148/.test(billingPosition);
 const[selected,setSelected]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const tripById=useMemo(()=>Object.fromEntries(data.trips.map(x=>[x.id,x])),[data.trips]),customerById=useMemo(()=>Object.fromEntries(data.customers.map(x=>[x.id,x])),[data.customers]),insurerById=useMemo(()=>Object.fromEntries(data.insurers.map(x=>[x.id,x])),[data.insurers]);
 async function monthlyCreated(result){
  setPendingPreview({kind:'invoice',id:result.id});
  await Promise.all([data.refresh(),onFinanceRefresh?.()]);
 }
 const billingTrip=tripById[selected?.trip_id]||{};
 const taxiTrip=isTaxiTrip(billingTrip.trip_type);
 const effectivePayer=taxiTrip?'private':payerType;
 const activeContract=selected?chooseContract(data.contracts||[],insurerById[selected.insurer_id],billingTrip.service_date,billingContractId||selected.contract_id,tripServiceType(billingTrip)):null;
 const availableContracts=selected?(data.contracts||[]).filter(c=>validOn(c,billingTrip.service_date)&&(c.service_type||'standard')===tripServiceType(billingTrip)&&c.insurer_id===selected.insurer_id):[];
 useEffect(()=>{setBillingContractId(selected?.contract_id||'');setBillingPosition(selected?.position_code||'')},[selected?.id]);
 const totals=visibleCases.reduce((sum,item)=>{
  if(item.payer_type==='insurer' ? stageFor(item)==='cases' : ['review','blocked'].includes(item.billing_status))sum.review++;
  if(item.payer_type==='insurer' ? stageFor(item)==='ready' : item.billing_status==='ready'&&!item.invoice_id)sum.ready++;
  sum.gross+=Math.round(Number(item.gross_amount||0)*100);
  return sum;
 },{review:0,ready:0,gross:0});
 async function recalc(e){e.preventDefault();setBusy(true);setError('');try{const fd=Object.fromEntries(new FormData(e.currentTarget).entries());const updated=await api.recalculate(selected,{...fd,...(taxiTrip?{payerType:'private'}:{})},data);setSelected(updated);await data.refresh();}catch(x){setError(x.message||'Berechnung fehlgeschlagen.')}finally{setBusy(false)}}
 async function invoice(item,method=null){setBusy(true);setError('');const r=await api.invoice(item,data,method);if(!r.ok)setError(r.message);else{await Promise.all([data.refresh(),onFinanceRefresh?.()]);setSelected(null);setCopayCheckout(null);setPendingPreview({kind:'invoice',id:r.data?.id});}setBusy(false)}
 async function receipt(item){setBusy(true);setError('');const r=await api.receipt(item,data,paymentMethod);if(!r.ok)setError(r.message);else{await Promise.all([data.refresh(),onFinanceRefresh?.()]);setReceiptTarget(null);setPendingPreview({kind:'receipt',id:r.data?.id});}setBusy(false)}
 async function ownInvoice(e){e.preventDefault();setBusy(true);setError('');try{const dueDate=new FormData(e.currentTarget).get('dueDate');const r=await api.ownInvoice(ownInvoiceTarget,data,dueDate);if(!r.ok)throw Error(r.message);await Promise.all([data.refresh(),onFinanceRefresh?.()]);setOwnInvoiceTarget(null);setPendingPreview({kind:'invoice',id:r.data?.id});}catch(e){setError(e.message||'Eigenanteilsrechnung konnte nicht erstellt werden.')}finally{setBusy(false)}}
 return <section className="billing-page">
  <nav className="batch-tabs" aria-label="Abrechnungspipeline">
   {[
    ['cases','Durchgeführt · zu prüfen'], ['ready','Bereit'], ['issued','Rechnung erstellt'],
    ['history','Versand & Rückmeldungen'], ['paid','Bezahlt'],
   ].map(([id,label])=><button key={id} type="button" className={view===id?'primary-button':'secondary-button'} aria-pressed={view===id} disabled={busy} onClick={()=>openView(id)}>{label}</button>)}
  </nav>
  <details className="dta-setup" open={['documents','private','monthly','monthlyPrivate'].includes(view)}>
   <summary>Weitere Abrechnungen und Belege</summary>
   <div className="batch-tabs">
    {[['documents','Belegprüfung'],['private','Privatfahrten'],['monthly','Monatliche Eigenanteile'],['monthlyPrivate','Private Monatsabrechnung']].map(([id,label])=><button key={id} type="button" className={view===id?'primary-button':'secondary-button'} aria-pressed={view===id} disabled={busy} onClick={()=>openView(id)}>{label}</button>)}
   </div>
  </details>
  {view==='documents'&&<>
   {documentCase&&<button type="button" className="secondary-button" onClick={()=>openView('cases')}>Zurück zur Pipeline</button>}
   <BillingDocumentReview key={documentCase||'all'} caseIds={documentCase?[documentCase]:undefined} clients={clients} trips={trips}/>
  </>}
  {view==='monthlyPrivate'&&<MonthlyPrivateBilling data={data} onCreated={monthlyCreated}/>}
  {view==='monthly'&&<MonthlyCopay canSendEpost={canSendEpost} onCreated={()=>Promise.all([data.refresh(),onFinanceRefresh?.()])}/>}
  {showCases&&<>
  {view==='ready'&&<label className="dta-insurer"><span>Krankenkasse</span><select value={insurerFilter} onChange={event=>setInsurerFilter(event.target.value)}><option value="">Alle Krankenkassen</option>{data.insurers.map(insurer=><option key={insurer.id} value={insurer.id}>{insurer.name}</option>)}</select></label>}
  <div className="billing-kpis"><div><FileWarning/><span><strong>{totals.review}</strong>zu prüfen</span></div><div><CheckCircle2/><span><strong>{totals.ready}</strong>bereit</span></div><div><BadgeEuro/><span><strong>{euro(totals.gross/100)}</strong>Gesamtbetrag</span></div></div>
  {documentError&&view!=='private'&&<div className="users-error" role="alert">Belegstatus konnte nicht geladen werden. {documentError}</div>}
  {error&&<div className="users-error">{error}</div>}{data.error&&<div className="users-error">{data.error}</div>}
  <div className="billing-table">
   <div className="billing-row billing-head"><span>Fahrt</span><span>Patient / Kasse</span><span>Position</span><span>km</span><span>Gesamt</span><span>Eigenanteil</span><span>Kasse / Privat</span><span>Status</span><span>Aktion</span></div>
   {data.loading?<div className="users-loading">Abrechnungsfälle werden geladen …</div>:!visibleCases.length?<p>Keine Fahrten in dieser Ansicht.</p>:visibleCases.map(item=>{const t=tripById[item.trip_id]||{},c=customerById[item.customer_id]||{},i=insurerById[item.insurer_id]||{},issued=financeData?.invoices?.find(x=>x.id===item.invoice_id);const documentCheck=documentChecks?.[item.id];
    const isInsurer=item.payer_type==='insurer';
    const needsDocuments=isInsurer&&documentCheck?.complete!==true;
    const needsKm=isInsurer&&Number(item.gross_amount)>0&&(!Number.isFinite(Number(item.billable_km))||Number(item.billable_km)<=0);
    const stage=stageFor(item);
    const stateLabel=stage==='paid'?'Bezahlt':needsDocuments?'Belege prüfen':status[item.billing_status]||item.billing_status;
    return <div className="billing-row" data-case-id={item.id} key={item.id}>
    <div data-label="Fahrt">{item.last_cancelled_invoice_id&&<small className="correction-case-label">Korrektur nach Storno</small>}<b>{t.service_date||'—'}</b><small>{t.trip_type||'Krankenfahrt'} · {t.direction==='return'?'Rückfahrt':'Hinfahrt'}</small></div><div data-label="Patient / Kasse"><b>{[c.first_name,c.last_name].filter(Boolean).join(' ')||'—'}</b><small>{item.payer_type==='private'?'Privatfahrt':i.short_name||i.name||'Kasse offen'}</small></div><b data-label="Position">{item.tariff_breakdown?.length?item.tariff_breakdown.map(l=>l.position_code).join(' · '):item.billing_position||item.position_code||'—'}</b><span data-label="km">{item.billable_km??'—'}</span><b data-label="Gesamt">{euro(item.gross_amount)}</b><span data-label="Eigenanteil">{euro(item.own_share_amount)}<small>{item.own_share_paid?(item.receipt_id?'Bezahlt · quittiert':'Rechnung bezahlt'):item.own_share_invoice_id?'Patientenrechnung offen':item.own_share_required?'Noch offen':item.copay_note||'Neu berechnen'}</small></span><b data-label="Kasse / Privat">{euro(item.payer_type==='private'?item.gross_amount:item.insurer_amount)}{issued&&<small>{issued.status==='paid'?'Rechnung bezahlt':'Rechnung offen'}</small>}</b><span data-label="Status" className={'billing-status '+(stage==='paid'?'completed':needsDocuments?'blocked':item.billing_status)}>{stateLabel}{needsDocuments&&<small>{documentCheck?.issues?.[0]||(documentChecks?'Belegfreigabe fehlt.':'Belegstatus wird geprüft.')}</small>}{needsKm&&<small>Kilometer prüfen · positiver Fahrtenbetrag</small>}{view==='cases'&&item.review_message&&<small>{item.review_message}</small>}</span>
    <div className="billing-actions">{needsDocuments&&stage!=='paid'&&<button type="button" className="text-button" onClick={()=>openDocuments(item.id)}>Belege öffnen</button>}<button className="text-button" onClick={()=>{setError('');setPayerType(item.payer_type||'insurer');setSelected(item)}}>Prüfen</button>{item.billing_status==='ready'&&!item.invoice_id&&!needsDocuments&&(isMonthlyPrivate(item,c)?<button className="text-button" onClick={()=>setView('monthlyPrivate')}>Monatsabrechnung</button>:<button className="text-button" disabled={busy} onClick={()=>{
      if(item.payer_type==='insurer'&&Number(item.own_share_amount)>0&&!item.own_share_paid&&!item.receipt_id&&!item.own_share_invoice_id){
        setError('');setCopayPayment('open');setCopayCheckout(item);
      }else invoice(item);
    }}>Rechnung</button>)}{item.own_share_invoice_id&&<button className="text-button" onClick={()=>{const doc=financeData?.invoices?.find(i=>i.id===item.own_share_invoice_id);if(doc)setPreview({kind:'invoice',doc});else setError('Rechnungsdaten zuerst neu laden.')}}>Eigenanteilsrechnung</button>}{item.payer_type==='insurer'&&item.copay_rule_version===1&&['ready','invoiced'].includes(item.billing_status)&&item.own_share_required&&!item.own_share_paid&&!item.receipt_id&&!item.own_share_invoice_id&&<button className="text-button" disabled={busy} onClick={()=>{setError('');setOwnInvoiceTarget(item)}}>Eigenanteil berechnen</button>}{item.payer_type==='insurer'&&item.copay_rule_version===1&&['ready','invoiced'].includes(item.billing_status)&&item.own_share_required&&!item.own_share_paid&&!item.own_share_invoice_id&&<button className="text-button" disabled={busy} onClick={()=>{setPaymentMethod('cash');setReceiptTarget(item)}}>Zuzahlung</button>}</div>
   </div>})}
   {!data.loading&&!data.cases.length&&<div className="module-empty"><ReceiptText/><h3>Noch keine Abrechnungsfälle</h3><p>Sobald eine Krankenfahrt abgeschlossen wird, erscheint sie hier automatisch zur Prüfung.</p></div>}
  </div>
  {selected&&<div className="modal-layer"><button className="modal-backdrop" onClick={()=>setSelected(null)}/><form role="dialog" aria-modal="true" aria-label="Abrechnung prüfen" className="modal-card compact-modal billing-check-modal" onSubmit={recalc}><div className="modal-head"><div><p className="eyebrow">ABRECHNUNG PRÜFEN</p><h2>{customerById[selected.customer_id]?.first_name} {customerById[selected.customer_id]?.last_name}</h2></div><button type="button" className="icon-button" aria-label="Abrechnung schließen" disabled={busy} onClick={()=>setSelected(null)}><X/></button></div>
   <p className="billing-review-note">{effectivePayer==='private'?'Privatfahrt: Preis gilt für diese Fahrtrichtung.':tripById[selected.trip_id]?.customer_mobility==='wheelchair'?'Rollstuhlfahrt – eigener Rollstuhlvertrag erforderlich.':'Sitzende Krankenfahrt.'} Tarifpositionen werden anhand des Fahrtags und dieser Angaben berechnet.</p>
   <div className="form-grid"><label><span>Kostenträger</span><select name="payerType" value={effectivePayer} onChange={e=>setPayerType(e.target.value)} disabled={taxiTrip||Boolean(selected.invoice_id||selected.receipt_id)}><option value="insurer">Krankenkasse</option><option value="private">Privatfahrt</option></select></label>{effectivePayer==='private'?<><label><span>Privatpreis € je Fahrtrichtung</span><input name="privateAmount" type="number" min="0.01" step="0.01" required defaultValue={selected.private_amount??tripById[selected.trip_id]?.private_price??''}/></label>{selected.customer_id&&<label><span>Abrechnungsrhythmus</span>
     <select name="privateBillingCycle" defaultValue={selected.private_billing_cycle??''}>
      <option value="">Kundeneinstellung</option>
      <option value="single">Diese Fahrt einzeln abrechnen</option>
      <option value="monthly">Diese Fahrt monatlich sammeln</option>
     </select>
   </label>}<label><span>MwSt. Privatfahrt</span><select name="privateVatRate" defaultValue={selected.private_vat_rate??tripById[selected.trip_id]?.private_vat_rate??0}><option value="0">0 %</option><option value="7">7 %</option><option value="19">19 %</option></select></label></>:<><label><span>Besetzte Abrechnungs-km</span><input name="billableKm" type="number" min="0" step="0.01" required={meterSelected} defaultValue={selected.billable_km??''}/></label>{!meterSelected&&<><label><span>Wartezeit Minuten</span><input name="waitingMinutes" type="number" min="0" defaultValue={selected.waiting_minutes||0}/></label>
   <label><span>Taxi / Mietwagen</span><select name="vehicleClass" defaultValue={selected.billing_vehicle_class||'unconfirmed'}><option value="unconfirmed">Bitte auswählen</option><option value="taxi">Taxi</option><option value="mietwagen">Mietwagen</option></select></label>
   <label><span>Einzel- / Serienfahrt</span><select name="journeyKind" defaultValue={selected.billing_journey_kind||(tripById[selected.trip_id]?.series_id?'series':'single')}><option value="single">Einzelfahrt</option><option value="series">Serienfahrt</option></select></label>
   <label><span>Pflichtfahrgebiet (Taxi)</span><select name="area" defaultValue={selected.billing_area||'unconfirmed'}><option value="unconfirmed">Nicht festgelegt / nicht erforderlich</option><option value="inside">Innerhalb</option><option value="outside">Fahrtbeginn oder -ende außerhalb</option></select></label>
   </>}{meterSelected&&<><input type="hidden" name="waitingMinutes" value="0"/><input type="hidden" name="vehicleClass" value="taxi"/><input type="hidden" name="journeyKind" value={selected.billing_journey_kind||'single'}/><input type="hidden" name="area" value="inside"/></>}
   <label><span>{meterSelected?'Taxameter-Fahrpreis € (Gesamtbetrag)':'Taxameterbetrag € (falls vereinbart)'}</span><input name="meterAmount" type="number" step="0.01" min={meterSelected?'0.01':'0'} required={meterSelected} defaultValue={selected.meter_amount??''}/></label>
   <label><span>Vertrag am Fahrtag</span><select name="contractId" value={activeContract?.id||''} onChange={e=>{setBillingContractId(e.target.value);setBillingPosition('')}} disabled={Boolean(selected.invoice_id||selected.own_share_invoice_id)}><option value="">Kein passender Vertrag</option>{activeContract&&!availableContracts.some(c=>c.id===activeContract.id)&&<option value={activeContract.id}>{activeContract.contract_name}</option>}{availableContracts.map(c=><option key={c.id} value={c.id}>{c.contract_name}</option>)}</select></label><ContractBillingFields key={`${selected.id}:${activeContract?.id||'none'}`} contract={activeContract} date={billingTrip.service_date} item={selected} onPositionChange={setBillingPosition}/>{meterSelected?<><label><span>Eigenanteil € (optional zur Prüfung)</span><input key={`${selected.id}:meter-own-share`} name="confirmedOwnShare" type="number" min="0" step="0.01" placeholder="Leer = automatisch"/></label><p className="billing-review-note wide">5148: Besetzte Kilometer und den gesamten Taxameter-Fahrpreis vor Abzug des Eigenanteils angeben. Kein Kilometerpreis und keine zusätzliche Pauschale. Der Eigenanteil wird anhand der Versicherung am Fahrtag geprüft; bei Abweichung wird nicht gespeichert. XX wird durch die ausgewählte Behandlung ersetzt.</p></>:<label><span>Eigenanteil € (automatisch)</span><input readOnly value={euro(selected.own_share_amount)}/></label>}<label><span>Status der Berechnung</span><input disabled value={status[selected.billing_status]||selected.billing_status}/></label></>}</div><p className="billing-review-note">{effectivePayer==='private'?'Der Kunde zahlt den gesamten Privatpreis.':selected.copay_note||'10 % je Fahrtrichtung, mindestens 5 €, höchstens 10 € und maximal der Fahrpreis. Befreiung gilt am Fahrtag.'}</p>
   {effectivePayer==='insurer'&&selected.tariff_breakdown?.length>0&&<div className="billing-tariff-lines"><h3>Gespeicherte Berechnung</h3>{selected.tariff_breakdown.map((line,index)=><div key={index}><span><b>{line.position_code}</b> {line.label}<small>{Number(line.quantity).toLocaleString('de-DE',{maximumFractionDigits:4})} {tariffUnits[line.unit]||line.unit} × {euro(line.price)}</small></span><strong>{euro(line.amount)}</strong></div>)}<div><span>Fahrtenwert</span><strong>{euro(selected.gross_amount)}</strong></div><div><span>Abzug Eigenanteil</span><strong>− {euro(selected.own_share_amount)}</strong></div><div><b>Kassenbetrag</b><strong>{euro(selected.insurer_amount)}</strong></div></div>}
   {selected.review_message&&<div className="billing-review-note">{selected.review_message}</div>}{error&&<div className="users-error">{error}</div>}<div className="modal-actions"><span/><button type="button" className="secondary-button" onClick={()=>setSelected(null)}>Abbrechen</button><button className="primary-button" disabled={busy||Boolean(selected.invoice_id||selected.own_share_invoice_id)}><Save size={17}/>{busy?'Berechnet …':'Neu berechnen & speichern'}</button></div></form></div>}
 {copayCheckout&&<div className="modal-layer">
  <button className="modal-backdrop" aria-label="Schließen" disabled={busy} onClick={()=>setCopayCheckout(null)}/>
  <form role="dialog" aria-modal="true" aria-label="Zuzahlung bei Rechnungsstellung" className="modal-card compact-modal billing-check-modal" onSubmit={e=>{e.preventDefault();invoice(copayCheckout,copayPayment==='open'?null:copayPayment)}}>
   <div className="modal-head"><h2>Zuzahlung · {euro(copayCheckout.own_share_amount)}</h2></div>
   <label><span>Zahlungsstatus</span><select value={copayPayment} disabled={busy} onChange={e=>setCopayPayment(e.target.value)}>
    <option value="open">Offen · Zuzahlungsrechnung erstellen</option>
    <option value="cash">Vollständig bar kassiert · Quittung erstellen</option>
    <option value="card">Vollständig per Karte kassiert · Quittung erstellen</option>
   </select></label>
   {error&&<p className="users-error" role="alert">{error}</p>}
   <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>setCopayCheckout(null)}>Abbrechen</button><button className="primary-button" disabled={busy}>Abrechnung erstellen</button></div>
  </form>
 </div>}
 {receiptTarget&&<div className="modal-layer"><button className="modal-backdrop" disabled={busy} onClick={()=>setReceiptTarget(null)}/><form role="dialog" aria-modal="true" aria-label="Eigenanteil quittieren" className="modal-card compact-modal billing-check-modal" onSubmit={e=>{e.preventDefault();receipt(receiptTarget)}}><div className="modal-head"><h2>Eigenanteil quittieren</h2><button type="button" className="icon-button" disabled={busy} aria-label="Schließen" onClick={()=>setReceiptTarget(null)}><X/></button></div><p>{tripById[receiptTarget.trip_id]?.direction==='return'?'Rückfahrt':'Hinfahrt'}: <strong>{euro(receiptTarget.own_share_amount)}</strong></p><label><span>Zahlungsart</span><select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)} disabled={busy}><option value="cash">Bar</option><option value="card">Karte</option></select></label><label className="refund-confirmation"><input type="checkbox" required disabled={busy}/>Der Eigenanteil wurde vollständig bezahlt.</label>{error&&<div className="users-error" role="alert">{error}</div>}<div className="modal-actions"><span/><button type="button" disabled={busy} className="secondary-button" onClick={()=>setReceiptTarget(null)}>Abbrechen</button><button className="primary-button" disabled={busy}>{busy?'Speichert …':'Quittung erstellen'}</button></div></form></div>}
 {ownInvoiceTarget&&<div className="modal-layer"><button className="modal-backdrop" disabled={busy} onClick={()=>setOwnInvoiceTarget(null)}/><form role="dialog" aria-modal="true" aria-label="Eigenanteilsrechnung erstellen" className="modal-card compact-modal billing-check-modal" onSubmit={ownInvoice}><div className="modal-head"><h2>Eigenanteilsrechnung</h2><button type="button" className="icon-button" aria-label="Schließen" disabled={busy} onClick={()=>setOwnInvoiceTarget(null)}><X/></button></div><p>{customerById[ownInvoiceTarget.customer_id]?.first_name} {customerById[ownInvoiceTarget.customer_id]?.last_name} · {tripById[ownInvoiceTarget.trip_id]?.service_date} · {tripById[ownInvoiceTarget.trip_id]?.direction==='return'?'Rückfahrt':'Hinfahrt'}</p><p>Patientenbetrag: <strong>{euro(ownInvoiceTarget.own_share_amount)}</strong></p><p className="billing-review-note">Separate Patientenrechnung aus unserem System. Der Kassenbetrag bleibt getrennt. Die Rechnung ist nach Erstellung offen und kann über Drucken / PDF für Post oder E-Mail gespeichert werden.</p><label><span>Fällig am</span><input name="dueDate" type="date" required defaultValue={new Date(Date.now()+14*86400000).toLocaleDateString('en-CA')} min={new Date().toLocaleDateString('en-CA')} disabled={busy}/></label>{error&&<div className="users-error" role="alert">{error}</div>}<div className="modal-actions"><span/><button type="button" className="secondary-button" disabled={busy} onClick={()=>setOwnInvoiceTarget(null)}>Abbrechen</button><button className="primary-button" disabled={busy}>{busy?'Erstellt …':'Patientenrechnung erstellen'}</button></div></form></div>}
 </>}
  {['ready','history'].includes(view)&&<Kassenabrechnung insurers={data.insurers} contracts={data.contracts} phase={view==='history'?'history':'prepare'} initialInsurerId={insurerFilter} dataVersion={data.cases} />}
 {preview&&<DocumentPreview invoiceForPost={preview.kind === 'invoice' ? preview.doc : undefined} canSendEpost={canSendEpost} postalHtml={!canSendEpost&&preview.kind==='invoice'&&renderInvoice(preview.doc,financeData?.invoiceItems||[],{postal:true})} title={preview.kind==='receipt'?`Quittung ${preview.doc.receipt_number}`:`Rechnung ${preview.doc.invoice_number}`} html={preview.kind==='receipt'?renderReceipt(preview.doc):renderInvoice(preview.doc,financeData?.invoiceItems||[])} onClose={()=>setPreview(null)}/>}
 </section>;
}
