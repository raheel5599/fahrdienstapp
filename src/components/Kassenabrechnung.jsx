import DtaFeedback from './DtaFeedback.jsx';
import bkkRoutes from '../data/bkkTp5Routes.json';
import {dta302MailRecipient,dta302TestMailAllowed} from '../../supabase/functions/_shared/dta302MailRoutes.js';
import {downloadKksSample} from '../data/kksSample.js';
import {aokPresetFor} from '../../supabase/functions/_shared/aokContracts.js';
import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,Download,FileWarning,RefreshCw,Save,ShieldCheck,X} from 'lucide-react';
import {dta302Api,downloadDta302,downloadItsgTestPair,requestItsgTestAction} from '../data/dta302.js';
import {berlinDate} from '../../supabase/functions/_shared/dta302.js';
const automaticStorage=import.meta.env.VITE_ITSG_TRANSPORT==='1';
const emptyRoute={payerIk:'',recipientIk:'',tariff:'',source:'',verifiedOn:'',contractId:''};
const euro=value=>value==null||!Number.isFinite(Number(value))?'—':Number(value).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const labels={insuranceNumber:'Versichertennummer',insuranceStatus:'Versichertenstatus (5 Stellen)',prescriptionDate:'Verordnungsdatum',bsnr:'Betriebsstättennummer',lanr:'Arztnummer',approvalNumber:'Genehmigungsnummer',approvalDate:'Genehmigungsdatum'};
export default function Kassenabrechnung({insurers=[],contracts=[],api=dta302Api,download=downloadDta302,phase="all",initialInsurerId="",dataVersion}){
 const [insurerId,setInsurerId]=useState(initialInsurerId),[snapshot,setSnapshot]=useState(null),[route,setRoute]=useState(emptyRoute),[selections,setSelections]=useState({}),[target,setTarget]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirmed,setConfirmed]=useState(false);
 const selection=selections[insurerId]||[];
 function setSelection(update) {
  setSelections(drafts=>({...drafts,[insurerId]:typeof update==='function'?update(drafts[insurerId]||[]):update}));
 }
 const [bkkQuery,setBkkQuery]=useState('');
 const bkkSearch=bkkQuery.trim().toLocaleLowerCase('de-DE');
 const bkkMatches=bkkSearch.length>=2?bkkRoutes.filter(([name,cardIk,payerIk])=>[name.toLocaleLowerCase('de-DE'),cardIk,payerIk].some(value=>value.includes(bkkSearch))):[];
 const generation=useRef(0),request=useRef(null);
 const selected=snapshot?.rows.filter(r=>selection.includes(r.id)&&!r.reason)||[];
 async function refresh(id=insurerId){
  const gen=++generation.current;setError('');setSnapshot(null);setConfirmed(false);request.current=null;
  if(!id){setBusy(false);return;}
  setBusy(true);
  try{const result=await api.inspect(id);if(gen===generation.current){setSnapshot(result);setRoute({...emptyRoute,...result.route});
    const eligibleIds=new Set(result.rows.filter(row=>!row.reason).map(row=>row.id));
    setSelections(drafts=>({...drafts,[id]:(drafts[id]||[]).filter(caseId=>eligibleIds.has(caseId))}));}}
  catch(e){if(gen===generation.current)setError(e.message);}
  finally{if(gen===generation.current)setBusy(false);}
 }
 useEffect(()=>{setInsurerId(initialInsurerId)},[initialInsurerId]);
 useEffect(()=>{refresh();return()=>{generation.current++}},[insurerId,api,dataVersion]);
 async function saveRoute(e){e.preventDefault();setBusy(true);setError('');try{await api.saveRoute(insurerId,route);await refresh();setNotice('Kassenanbindung gespeichert.');}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function saveMetadata(e){e.preventDefault();setBusy(true);setError('');try{await api.saveMetadata(insurerId,target.id,target.metadata);setTarget(null);await refresh();setNotice('Zusatzangaben gespeichert. Rechnungsbeträge bleiben erhalten.');}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function exportFiles(){
  if(!confirmed||!selected.length)return;
  setBusy(true);setError('');
  try{
   if(request.current?.mode!=='test')request.current={mode:'test',id:crypto.randomUUID(),entries:selected.map(r=>({id:r.id,fingerprint:r.fingerprint}))};
   const result=await api.export(insurerId,request.current.entries,request.current.id);
   if(!automaticStorage)download(result);
   setSelection([]);
   await refresh();
   if(automaticStorage){
    setBusy(true);
    try {
     await storePair(result.id);
     setNotice('Testexport erstellt und das ITSG-Dateipaar geschützt auf dem Server abgelegt.');
    } catch(e) {
     setError(`Der Testexport ist gespeichert. Ablage unter „Versand & Rückmeldungen“ wiederholen. ${e.message}`);
    }
   }else{
    setNotice(`${result.count} Testdatei(en) erstellt und im Exportverlauf gespeichert. Noch nicht versandt.`);
   }
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 async function createRealExport() {
  if(!snapshot.canCreateReal||!confirmed||selected.length!==1)return;
  const [row]=selected;
  if(!window.confirm(`Echtlieferung für Rechnung ${row.invoiceNumber} vorbereiten? Es wird noch keine Mail gesendet.`))return;
  setBusy(true);setError('');setNotice('');
  try {
   const readiness=await requestItsgTestAction(insurerId,'real-ready');
   if(readiness.ready!==true)throw Error('Echtversand für diese Kasse noch nicht eingerichtet.');
   if(request.current?.mode!=='real'){
    request.current={mode:'real',id:crypto.randomUUID(),entries:[{id:row.id,fingerprint:row.fingerprint}]};
   }
   const result=await api.export(insurerId,request.current.entries,request.current.id,'real');
   setSelection([]);
   await refresh();
   setBusy(true);
   try {
    await storePair(result.id,'real');
    setNotice('Echtlieferung geschützt abgelegt. Unter „Versand & Rückmeldungen“ kannst du den Versand freigeben.');
   } catch(e) {setError(`Echtlieferung angelegt. Ablage im Verlauf wiederholen. ${e.message}`);}
  } catch(e) {setError(e.message)}
  finally {setBusy(false)}
 }
 async function repeat(id){setBusy(true);setError('');try{download(await api.download(id));}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function seal(id){
  setBusy(true);setError('');setNotice('');
  try{await downloadItsgTestPair(id);setNotice('Verschlüsseltes Testdateipaar heruntergeladen. Noch nicht versandt.');}
  catch(e){setError(e.message)}finally{setBusy(false)}
 }
 async function storePair(id, mode='test') {
  const result=await requestItsgTestAction(id,mode==='real'?'real-store':'store');
  if(result.stored!==true)throw Error('Die Dateiablage wurde nicht bestätigt.');
 }
 async function savePair(id, mode='test') {
  setBusy(true);setError('');setNotice('');
  try {
   await storePair(id,mode);
   setNotice('ITSG-Dateipaar geschützt auf dem Server gespeichert.');
  } catch(e) {setError(e.message)}
  finally {setBusy(false)}
 }
 async function dispatchPair(id, send, mode='test') {
  const prefix=mode==='real'?'real-':'';
  setBusy(true);setError('');setNotice('');
  try {
   let result=await requestItsgTestAction(id,prefix+'send-status');
   if(send&&result.status==='unsent'){
    if(!result.canSend)throw Error('Diese Lieferung ist noch nicht versandfähig. Versandfreigabe und Dateipaar prüfen.');
    if(!window.confirm(`${mode==='real'?`Echte Rechnung ${result.invoiceNumber}`:'Testdateipaar'} an ${result.recipient} mit Betreff 600637496 versenden?`))return;
    result=await requestItsgTestAction(id,prefix+'send');
   }
   if(result.status==='unknown')throw Error('Versandstatus unklar. Diese Lieferung wird nicht automatisch erneut versendet.');
   setNotice(result.status==='submitted'
    ? 'IONOS hat die Lieferung zum Versand angenommen.'
    : 'Lieferung noch nicht versandt.');
  } catch(e) {setError(e.message)}
  finally {setBusy(false)}
 }
 async function testMailbox(id, action) {
  setBusy(true);setError('');setNotice('');
  try {
   const result=await requestItsgTestAction(id,action);
   setNotice(action==='mail-test'
    ? 'IONOS hat die interne Testmail angenommen.'
    : result.received
     ? 'Interne Testmail im Abrechnungspostfach gefunden.'
     : 'Interne Testmail bisher nicht im Posteingang gefunden.');
  } catch(e) {setError(e.message)}
  finally {setBusy(false)}
 }
 function field(key,value){setTarget(t=>({...t,metadata:{...t.metadata,[key]:value}}))}
 function addressField(side,key,value){setTarget(t=>({...t,metadata:{...t.metadata,[side]:{...t.metadata[side],[key]:value}}}))}
 const [feedbackByRun,setFeedbackByRun]=useState({});
 const feedbackRuns=snapshot?.runs;
 useEffect(()=>{
  if(!automaticStorage||phase!=='history'||!feedbackRuns?.length)return;
  let active=true;
  let offset=0;
  let timer;
  async function poll(){
   if(document.visibilityState==='visible'){
    const runs=feedbackRuns.slice(offset,offset+5);
    for(const run of runs){
     if(!active)return;
     let feedback;
     try {
      feedback=await requestItsgTestAction(run.id,run.mode==='real'?'real-feedback':'feedback');
     } catch {
      feedback={status:'unavailable'};
     }
     if(active)setFeedbackByRun(previous=>({...previous,[run.id]:feedback}));
    }
    offset=offset+5>=feedbackRuns.length?0:offset+5;
   }
   if(active)timer=setTimeout(poll,60000);
  }
  poll();
  return()=>{active=false;clearTimeout(timer)};
 },[phase,feedbackRuns]);
 const eligible=snapshot?.rows.filter(r=>!r.reason)||[];
 const deliveryEmail=snapshot?.routeError?null:dta302MailRecipient(snapshot?.route?.recipientIk);
 return <section className="batch-panel dta-page">
  <div className="batch-heading"><div><p className="eyebrow">DATENAUSTAUSCH · §302</p><h2>{phase==='history'?'Exportverlauf':'Dateipaar vorbereiten'}</h2></div><button className="secondary-button" disabled={busy||!insurerId} onClick={()=>refresh()}><RefreshCw size={17}/>Aktualisieren</button></div>
  {phase!=='history'&&<>
  <p>Vorhandene Kassenrechnungen prüfen und als elektronische Abrechnungsdateien vorbereiten. Rechnungsnummern, Tarifpositionen und Eigenanteile werden übernommen.</p>
  <div className="dta-stage-grid" aria-label="Stand des Datenaustauschs"><div><CheckCircle2/><b>Bestehende Abrechnung</b><small>Keine zweite Rechnung</small></div><div><FileWarning/><b>Testdateien vorbereiten</b><small>Pflichtangaben je Fahrt prüfen</small></div><div className="dta-pending"><ShieldCheck/><b>Echtversand ausstehend</b><small>Zertifikat · Auftragsdatei · Annahmestellentest</small></div></div>
  {import.meta.env.VITE_ITSG_TRANSPORT==='1'&&<p className="billing-review-note">Im Exportverlauf kannst du vorbereitete Testläufe als verschlüsseltes ITSG-Dateipaar mit Auftragsdatei herunterladen, sobald der ITSG-Dienst eingerichtet ist.</p>}
  <details className="dta-setup">
   <summary>Auftragsdatei lokal prüfen</summary>
   <p>Das Muster zeigt den Aufbau einer .AUF-Datei mit fiktiven Daten. Es dient der Formatprüfung und darf nicht eingereicht werden.</p>
   <button type="button" className="secondary-button" onClick={downloadKksSample}><Download size={17}/>AUF-Muster herunterladen</button>
  </details>
  </>}
  <label className="dta-insurer"><span>Krankenkasse für Datenaustausch</span><select value={insurerId} disabled={busy} onChange={e=>{setNotice('');setTarget(null);setInsurerId(e.target.value)}}><option value="">Krankenkasse auswählen</option>{insurers.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
  {phase!=='history'&&<details className="dta-setup">
   <summary>BKK-Annahmestelle für Krankenfahrten nachschlagen</summary>
   <p>§302-Kostenträgerdatei BK05Q426.KE0, gültig ab 01.10.2026. Tarif und Testverfahren werden je Kasse separat eingerichtet.</p>
   <label className="dta-insurer"><span>BKK-Name oder IK</span><input type="search" value={bkkQuery} onChange={event=>setBkkQuery(event.target.value)} /></label>
   {bkkSearch.length>=2&&<div className="batch-list">
    {bkkMatches.slice(0,12).map(([name,cardIk,payerIk,recipientIk,recipientName,email])=><article key={cardIk} className="batch-card">
     <strong>{name}</strong><span>Karten-IK {cardIk} · Kostenträger-IK {payerIk}</span>
     <span>{recipientName} · Annahme-IK {recipientIk} · {email}</span>
    </article>)}
    {!bkkMatches.length&&<p>Kein Eintrag für diese Suche gefunden.</p>}
    {bkkMatches.length>12&&<p>{bkkMatches.length} Treffer. Suche eingrenzen, um weitere Einträge anzuzeigen.</p>}
   </div>}
  </details>}
  {notice&&<p role="status" className="billing-review-note">{notice}</p>}{error&&!target&&<p className="users-error" role="alert">{error}</p>}
  {busy&&<p role="status">Kassenabrechnung wird geprüft …</p>}
  {snapshot&&<>
   <p className="billing-review-note">{deliveryEmail
    ? <>Versandadresse der Annahmestelle <strong>{deliveryEmail}</strong></>
    : 'Für diese Annahmestelle ist keine Versandadresse hinterlegt.'}</p>
   {deliveryEmail&&!dta302TestMailAllowed(snapshot.route?.recipientIk,snapshot.route?.payerIk)&&
    <p className="billing-review-note">{snapshot.route?.payerIk==='104940005'
      ? 'BARMER verarbeitet keine Testlieferungen.'
      : 'Versandadresse geprüft. Testversand für diese Kasse noch nicht bestätigt.'}</p>}
   {phase!=='history'&&<>
   <details className="dta-setup" open={Boolean(snapshot.routeError)}><summary>Kassenanbindung & Tarifkennzeichen</summary><form onSubmit={saveRoute}>
    <p>IK der Krankenkasse: {insurers.find(i=>i.id===insurerId)?.ik_number||'Unter Kassen & Verträge ergänzen'}. Empfänger-IK und Kostenträger-IK aus der aktuellen Kostenträgerdatei übernehmen; Tarifkennzeichen aus dem Vertrag. Bei mehreren Tarifen getrennte Läufe vorbereiten.</p>
    <div className="form-grid"><label><span>Vertrag für das Tarifkennzeichen</span><select required value={route.contractId} disabled={busy||!snapshot.canConfigure} onChange={e=>{const contract=contracts.find(c=>c.id===e.target.value),preset=aokPresetFor(contract);setRoute(r=>({...r,contractId:e.target.value,tariff:preset?preset.actk.slice(2):'',source:preset?preset.source:''}))}}><option value="">Vertrag auswählen</option>{contracts.map(c=><option key={c.id} value={c.id}>{c.contract_name}</option>)}</select></label>{[['payerIk','IK Kostenträger'],['recipientIk','IK Annahmestelle (Entschlüsselung)'],['tariff','Tarifkennzeichen laut Vertrag'],['source','Quelle / Dateistand'],['verifiedOn','Zuordnung geprüft am']].map(([key,label])=><label key={key}><span>{label}</span><input required type={key==='verifiedOn'?'date':'text'} max={key==='verifiedOn'?berlinDate():undefined} maxLength={key.includes('Ik')?9:key==='tariff'?5:180} value={route[key]} disabled={busy||!snapshot.canConfigure} onChange={e=>setRoute(r=>({...r,[key]:e.target.value}))}/></label>)}</div>
    {snapshot.routeError&&<p className="batch-blocked">{snapshot.routeError}</p>}{snapshot.canConfigure?<button className="secondary-button" disabled={busy}><Save size={17}/>Anbindung speichern</button>:<p>Die Administration richtet die Kassenanbindung ein.</p>}
   </form></details>
   <div className="batch-summary"><strong>{selected.length} ausgewählt</strong><span>{eligible.length} für Testexport bereit</span><span>{snapshot.rows.length-eligible.length} mit offenen Angaben</span></div>
   <div className="batch-toolbar"><label><input type="checkbox" checked={eligible.length>0&&selected.length===eligible.length} disabled={busy||!eligible.length||eligible.length>100} onChange={e=>{request.current=null;setSelection(e.target.checked?eligible.map(r=>r.id):[]);setConfirmed(false)}}/>Alle bereiten Rechnungen auswählen</label></div>
   <div className="batch-list">{snapshot.rows.map(row=><article className="batch-card dta-case" key={row.id}>
    <label><input type="checkbox" aria-label={`Rechnung ${row.invoiceNumber||row.patient} auswählen`} checked={selection.includes(row.id)} disabled={busy||Boolean(row.reason)} onChange={e=>{request.current=null;setSelection(s=>e.target.checked?[...s,row.id]:s.filter(id=>id!==row.id));setConfirmed(false)}}/><span><b>{row.patient}</b><small>{row.invoiceNumber||'Rechnung noch erstellen'} · {row.date}</small><small>{row.from} → {row.to}</small><small>Fahrt {euro(row.grossAmount)} · Eigenanteil {euro(row.ownShareAmount)} · Kasse {euro(row.insurerAmount)}</small></span></label>
    <div className="dta-case-actions"><span className={row.reason?'batch-blocked':'dta-ready'}>{row.reason||'Für Testexport bereit'}</span><button className="secondary-button" disabled={busy} onClick={()=>{setError('');setTarget(structuredClone(row))}}>Angaben prüfen</button></div>
   </article>)}</div>
   {!snapshot.rows.length&&<p>Keine Kassenabrechnungsfälle für diese Krankenkasse vorhanden.</p>}
   {selected.length>0&&<div className="batch-summary" aria-label="Auswahl für die Lieferung">
    <strong>{insurers.find(insurer=>insurer.id===insurerId)?.name}</strong>
    <span>{selected.length} {selected.length===1?'Rechnung':'Rechnungen'}</span>
    <span>Kassenbetrag {euro(selected.reduce((total,row)=>total+Math.round(Number(row.insurerAmount)*100),0)/100)}</span>
    {deliveryEmail&&<span>{deliveryEmail}</span>}
   </div>}
   <div className="dta-export"><label><input type="checkbox" checked={confirmed} disabled={busy||!selected.length} onChange={e=>setConfirmed(e.target.checked)}/>{automaticStorage?'Ich habe die Auswahl geprüft. Das ITSG-Testdateipaar wird geschützt auf dem Server abgelegt.':'Ich habe die Auswahl geprüft und möchte unverschlüsselte Testdateien herunterladen. Es erfolgt kein Versand.'}</label><button className="primary-button" disabled={busy||!confirmed||!selected.length||selected.length>100} onClick={exportFiles}>{automaticStorage?<ShieldCheck size={17}/>:<Download size={17}/>}§302-Testexport erstellen</button>{automaticStorage&&snapshot.canCreateReal&&<button type="button" className="primary-button" disabled={busy||!confirmed||selected.length!==1} onClick={createRealExport}>Echtlieferung vorbereiten</button>}</div>
   </>}
   {phase!=='prepare'&&<div className="dta-history">{phase==='all'&&<h3>Exportverlauf</h3>}<p>Gespeicherte Testläufe erneut herunterladen. Ein Download bestätigt weder Versand noch Zahlung.</p>{snapshot.runs.length?snapshot.runs.map(run=>run.mode==='real'?<div className="dta-history-row" key={run.id}>
    <span><b>Echtlieferung · Referenz {String(run.first_reference).padStart(5,'0')}</b><small>{new Date(run.created_at).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})}</small></span>
    <DtaFeedback feedback={feedbackByRun[run.id]}/>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>savePair(run.id,'real')}>Ablage wiederholen</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={()=>dispatchPair(run.id,false,'real')}>Versandstatus prüfen</button>
    <button type="button" className="primary-button" disabled={busy} onClick={()=>dispatchPair(run.id,true,'real')}>Echtlieferung versenden</button>
   </div>:<div className="dta-history-row" key={run.id}><span><b>Testexport · Referenz {String(run.first_reference).padStart(5,'0')}</b><small>{new Date(run.created_at).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})}</small></span><DtaFeedback feedback={feedbackByRun[run.id]}/><button className="secondary-button" disabled={busy} onClick={()=>repeat(run.id)}><Download size={17}/>Erneut herunterladen</button>{import.meta.env.VITE_ITSG_TRANSPORT==='1'&&<button className="secondary-button" disabled={busy} onClick={()=>seal(run.id)}><ShieldCheck size={17}/>ITSG-Testdateipaar herunterladen</button>}{import.meta.env.VITE_ITSG_TRANSPORT==='1'&&phase==='history'&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>savePair(run.id)}><ShieldCheck size={17}/>Geschützt ablegen</button>}{automaticStorage&&phase==='history'&&<>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>dispatchPair(run.id,false)}>Versandstatus prüfen</button>
     {dta302TestMailAllowed(snapshot.route?.recipientIk,snapshot.route?.payerIk)&&<button type="button" className="primary-button" disabled={busy} onClick={()=>dispatchPair(run.id,true)}>Testdateipaar versenden</button>}
    </>}{import.meta.env.VITE_ITSG_TRANSPORT==='1'&&phase==='history'&&run===snapshot.runs[0]&&<>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>testMailbox(run.id,'mail-test')}>Interne Testmail senden</button>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>testMailbox(run.id,'mail-status')}>Posteingang prüfen</button>
    </>}</div>):<p>Noch keine Testexporte erstellt.</p>}</div>}
  </>}
  {target&&<div className="modal-layer"><button className="modal-backdrop" disabled={busy} aria-label="Angaben schließen" onClick={()=>setTarget(null)}/><form role="dialog" aria-modal="true" aria-label="Zusatzangaben für Kassenabrechnung" className="modal-card compact-modal billing-check-modal dta-dialog" onSubmit={saveMetadata}>
   <div className="modal-head"><div><p className="eyebrow">§302 · ZUSATZANGABEN</p><h2>{target.patient}</h2></div><button type="button" className="icon-button" disabled={busy} aria-label="Schließen" onClick={()=>setTarget(null)}><X/></button></div>
   <p>{target.invoiceNumber||'Rechnung noch erstellen'} · {target.date}</p><p className="billing-review-note">Angaben aus Karte, Verordnung und Genehmigung prüfen. BSNR/LANR 999999999 nur verwenden, wenn nicht vorhanden. Bei fehlender Versichertennummer oder Status wird die vollständige Patientenanschrift benötigt.</p>
   <div className="form-grid">{Object.entries(labels).map(([key,label])=><label key={key}><span>{label}</span><input type={key.endsWith('Date')?'date':'text'} value={target.metadata[key]||''} disabled={busy} onChange={e=>field(key,e.target.value)}/></label>)}
    <label><span>Zuzahlung dieser Fahrt</span><select value={target.metadata.copayCode} disabled={busy} onChange={e=>field('copayCode',e.target.value)}><option value="">Bitte bestätigen</option><option value="0">0 · Keine gesetzliche Zuzahlung</option><option value="1">1 · Zuzahlungsbefreit</option><option value="3">3 · Zuzahlungspflichtig</option></select></label>
    <label><span>Genehmigungsart</span><select value={target.metadata.approvalType} disabled={busy} onChange={e=>field('approvalType',e.target.value)}><option value="E1">E1 · Einzelfall</option><option value="E2">E2 · Langfristig</option></select></label>
   </div>
   {['pickup','destination'].map(side=><fieldset className="dta-address" key={side}><legend>{side==='pickup'?'Abholort':'Zielort'}</legend><p>{side==='pickup'?target.from:target.to}</p><div className="form-grid">{[['street','Straße und Hausnummer'],['postalCode','Postleitzahl'],['city','Ort']].map(([key,label])=><label key={key}><span>{label}</span><input value={target.metadata[side]?.[key]||''} maxLength={key==='street'?30:key==='postalCode'?5:25} disabled={busy} onChange={e=>addressField(side,key,e.target.value)}/></label>)}</div></fieldset>)}
   {error&&<p className="users-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>setTarget(null)}>Abbrechen</button><button className="primary-button" disabled={busy}><Save size={17}/>Zusatzangaben speichern</button></div>
  </form></div>}
 </section>;
}
