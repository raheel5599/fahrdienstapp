import SoloTripPayment from './SoloTripPayment.jsx';
import DispatchRadio from './DispatchRadio.jsx';
import TaxiLiveRide from './TaxiLiveRide.jsx';
import DriverOfflinePanel from './DriverOfflinePanel.jsx';
import {useDriverOffline} from '../hooks/useDriverOffline.js';
import Messages from './Messages.jsx';
import DriverShiftPanel from './DriverShiftPanel.jsx';
import DriverCompleteSheet from './DriverCompleteSheet.jsx';
import {uploadDocument} from '../data/documents.js';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Bell,BellOff,Car,CheckCircle2,LogOut,MapPin,MapPinned,Navigation,Route} from 'lucide-react';
import {APP_CONFIG} from '../config/app.js';
import {DRIVER_WORKFLOW,STATUS_LABELS,TRIP_STATUS} from '../domain/trips.js';
import {updateTripStatus} from '../data/dispatch.js';

function StatusPill({status}){return <span className={'status-pill status-'+status}><span className="dot"/>{STATUS_LABELS[status]||status}</span>;}
function dateLabel(date){return new Date(date+'T00:00:00').toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'});}
function statusTime(trip){
  const map={geplant:trip.assignedAt,auf_dem_weg:trip.onTheWayAt,angekommen:trip.arrivedAt,in_fahrt:trip.startedAt,abgeschlossen:trip.completedAt};
  const value=map[trip.status];
  return value?new Date(value).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'—';
}
function minutesUntil(trip){
  if(!trip?.date||!trip?.time)return null;
  return Math.round((new Date(trip.date+'T'+trip.time+':00').getTime()-Date.now())/60000);
}
function mapUrl(address){
  const target=encodeURIComponent(address||'');
  const isiOS=/iPad|iPhone|iPod/.test(navigator.userAgent);
  return isiOS?'https://maps.apple.com/?daddr='+target:'https://www.google.com/maps/dir/?api=1&destination='+target;
}
function readNotified(){
  try{return JSON.parse(localStorage.getItem('tariq-driver-notified-v1')||'{}');}
  catch{return {};}
}
function rememberNotified(key){
  const map=readNotified();
  map[key]=Date.now();
  const cutoff=Date.now()-7*24*60*60*1000;
  Object.keys(map).forEach(k=>{if(map[k]<cutoff)delete map[k];});
  localStorage.setItem('tariq-driver-notified-v1',JSON.stringify(map));
}
function wasNotified(key){
  const ts=readNotified()[key];
  return Boolean(ts&&Date.now()-ts<48*60*60*1000);
}
async function notify(title,body,tag){
  if(!('Notification'in window)||Notification.permission!=='granted')return false;
  try{
    if('serviceWorker'in navigator){
      const registration=await navigator.serviceWorker.ready;
      await registration.showNotification(title,{body,tag,renotify:true,data:{url:'/'}})
      return true;
    }
    new Notification(title,{body,tag});
    return true;
  }catch{return false;}
}

const defaultUploadProof=(file,meta)=>uploadDocument(file,{kind:'transport_proof',...meta});

export default function DriverPortal({data,user,onLogout,shiftApi,messagesApi,offlineSend,statusApi=updateTripStatus,taxiApi,uploadProof=defaultUploadProof}){
  const [shiftState,setShiftState]=useState({shift:null,allowed:false,error:''});
  const [taxiActive,setTaxiActive]=useState(false);
  const taxiBlocked=Boolean(shiftState.shift)&&taxiActive;
  const [messagesOpen,setMessagesOpen]=useState(false);
  const offline=useDriverOffline(user,data,shiftApi,offlineSend);
  const shownData=offline.enabled?{...data,trips:offline.trips,loading:data.loading&&offline.online}:data;
  const offlineBlocked=offline.enabled&&((!offline.online&&!offline.valid)||offline.queue.some(e=>e.state==='blocked'));

  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [completing,setCompleting]=useState(null);
  const [permission,setPermission]=useState(typeof Notification!=='undefined'?Notification.permission:'unsupported');
  const timerRef=useRef(null);

  const visibleTrips=useMemo(
    ()=>shownData.trips.filter(t=>!['abgeschlossen','storniert','no_show'].includes(t.status)),
    [shownData.trips]
  );
  const active=useMemo(
    ()=>visibleTrips.find(t=>[TRIP_STATUS.ON_THE_WAY,TRIP_STATUS.ARRIVED,TRIP_STATUS.IN_PROGRESS].includes(t.status))
      || visibleTrips.find(t=>t.status===TRIP_STATUS.PLANNED)
      || null,
    [visibleTrips]
  );
  const upcoming=visibleTrips.filter(t=>t.id!==active?.id);
  const progressIndex=active?DRIVER_WORKFLOW.indexOf(active.status):-1;
  const dueIn=active?.status===TRIP_STATUS.PLANNED?minutesUntil(active):null;
  const actions=[
    [TRIP_STATUS.ON_THE_WAY,'Auf dem Weg',Route],
    [TRIP_STATUS.ARRIVED,'Angekommen',MapPinned],
    [TRIP_STATUS.IN_PROGRESS,'Fahrt starten',Car],
    [TRIP_STATUS.COMPLETED,'Fahrt beenden',CheckCircle2]
  ];

  async function requestNotifications(){
    if(!('Notification'in window)){setPermission('unsupported');return;}
    const next=await Notification.requestPermission();
    setPermission(next);
  }

  useEffect(()=>{
    if(permission!=='granted')return undefined;

    const check=async()=>{
      for(const trip of data.trips){
        if(trip.status===TRIP_STATUS.PLANNED){
          const assignedKey='assigned:'+trip.id+':'+String(trip.assignedAt||'');
          if(trip.assignedAt&&!wasNotified(assignedKey)){
            const assignedAgo=Date.now()-new Date(trip.assignedAt).getTime();
            if(assignedAgo>=0&&assignedAgo<5*60*1000){
              if(await notify('Neuer Fahrauftrag',trip.time+' Uhr · '+(trip.patient||'Kunde')+' · '+trip.to,assignedKey))rememberNotified(assignedKey);
            }
          }
          const mins=minutesUntil(trip);
          const soonKey='soon:'+trip.id+':'+trip.date+':'+trip.time;
          if(mins!==null&&mins<=15&&mins>=0&&!wasNotified(soonKey)){
            if(await notify('Fahrt beginnt bald','Start in '+mins+' Minuten · '+(trip.patient||'Kunde'),soonKey))rememberNotified(soonKey);
          }
          const overdueKey='overdue:'+trip.id+':'+trip.date+':'+trip.time;
          if(mins!==null&&mins<0&&mins>=-60&&!wasNotified(overdueKey)){
            if(await notify('Fahrtstatus prüfen','Die geplante Startzeit ist seit '+Math.abs(mins)+' Minuten überschritten.',overdueKey))rememberNotified(overdueKey);
          }
        }
        if(trip.status==='storniert'){
          const cancelKey='cancel:'+trip.id+':'+String(trip.cancelledAt||trip.updatedAt||'');
          if(!wasNotified(cancelKey)){
            if(await notify('Fahrt storniert',(trip.patient||'Kunde')+' · '+trip.date+' · '+trip.time,cancelKey))rememberNotified(cancelKey);
          }
        }
      }
    };

    check();
    timerRef.current=window.setInterval(check,60000);
    return()=>{if(timerRef.current)window.clearInterval(timerRef.current);};
  },[permission,data.trips]);

  async function changeStatus(status){
    if(!active||!shiftState.allowed||taxiBlocked)return false;
    setBusy(true);setError('');
    const result=offline.enabled?await offline.status(active,status,shiftState.shift):await statusApi(active.id,status);
    setBusy(false);
    if(!result.ok){setError(result.message||'Status konnte nicht geändert werden.');return false;}
    if(!offline.enabled)await data.refresh();
    return true;
  }
  const nextAction=active?actions.find(([status])=>DRIVER_WORKFLOW.indexOf(status)===progressIndex+1):null;
  const vehicleMatches=!active?.vehicleId||active.vehicleId===shiftState.shift?.vehicle_id;
  const nextDisabled=!nextAction||!vehicleMatches||busy||taxiBlocked||!shiftState.allowed||offlineBlocked||offline.syncing;
  const deviceOnline=offline.enabled?offline.online:(typeof navigator==='undefined'||navigator.onLine);
  function runNext(){
    if(!nextAction||nextDisabled)return;
    if(nextAction[0]===TRIP_STATUS.COMPLETED){setCompleting(active);return;}
    changeStatus(nextAction[0]);
  }

  return <div className="driver-app">
    <header className="driver-topbar">
      <strong className="driver-brand">{APP_CONFIG.name}</strong>
      <div className="driver-online"><span className="online-dot"/> {shiftState.shift?shiftState.shift.state==='paused'?'Pause':taxiActive?'Schicht · Einsteigerstatus prüfen / besetzt':active?'Schicht · im Einsatz':'Schicht · verfügbar':'Keine Schicht'}</div>
      <div className="driver-select">
        <div className="driver-identity"><strong>{user.name}</strong><span>Fahrer</span></div>
        <button className="secondary-button" onClick={()=>{if(offline.queue.length){setError('Noch nicht übertragene Fahrtmeldungen vorhanden. Zuerst übertragen oder mit dem Büro klären.');return}onLogout()}}><LogOut size={17}/> Konto abmelden</button>
      </div>
    </header>

    <main className="driver-content">
      <DispatchRadio user={user}/>
      <DriverShiftPanel api={offline.api} onState={setShiftState} changeBlocked={taxiBlocked||(offline.enabled&&(!offline.online||offline.queue.length>0))}/>
      {offline.enabled&&<DriverOfflinePanel offline={offline} blocked={offlineBlocked}/>}
      <button className="secondary-button" aria-expanded={messagesOpen} onClick={()=>setMessagesOpen(v=>!v)}>{messagesOpen?'Nachrichten schließen':'Nachrichten mit dem Büro'}</button>
      {messagesOpen&&<Messages api={messagesApi}/>}
      {shiftState.shift&&user.businessUnitId&&<TaxiLiveRide api={taxiApi} user={user} shiftId={shiftState.shift.id} online={offline.online} disabled={!shiftState.allowed||Boolean(active&&active.status!==TRIP_STATUS.PLANNED)||offlineBlocked||busy||offline.syncing||!offline.online} onActiveChange={setTaxiActive} vehicle={shiftState.shift.vehicle_registration}/> }
      {shiftState.shift&&<><div className="driver-page-heading">
        <div><p className="eyebrow">FAHRER WEB APP</p><h1>Meine Aufträge</h1><p>Zugewiesene Fahrten erscheinen automatisch und werden live mit dem Büro synchronisiert.</p></div>
        <div className="driver-count">{visibleTrips.length}<span>offene Aufträge</span></div>
      </div>

      {permission==='default'&&<div className="driver-notification-banner"><Bell/><div><strong>Fahrtbenachrichtigungen aktivieren</strong><span>Neue Aufträge und Erinnerungen direkt auf diesem Gerät anzeigen.</span></div><button className="primary-button" onClick={requestNotifications}>Aktivieren</button></div>}
      {permission==='denied'&&<div className="driver-notification-banner muted"><BellOff/><div><strong>Benachrichtigungen sind blockiert</strong><span>Bitte in den Geräteeinstellungen für diese Web-App freigeben.</span></div></div>}

      {error&&<div className="users-error">{error}</div>}
      {data.error&&<div className="users-error">{data.error}</div>}

      {active&&active.status===TRIP_STATUS.PLANNED&&dueIn!==null&&dueIn<=15&&dueIn>=0&&<div className="driver-reminder"><strong>Fahrt beginnt bald</strong><span>Geplanter Start in {dueIn} Minuten. Bitte rechtzeitig auf „Auf dem Weg“ stellen.</span></div>}
      {active&&active.status===TRIP_STATUS.PLANNED&&dueIn!==null&&dueIn<0&&<div className="driver-reminder overdue"><strong>Status prüfen</strong><span>Die geplante Startzeit ist seit {Math.abs(dueIn)} Minuten überschritten.</span></div>}

      {shownData.loading?<section className="empty-driver-state"><Car/><h2>Aufträge werden geladen …</h2></section>:active?(
        <section className="driver-current">
          <div className="current-badge">AKTUELLE FAHRT · {dateLabel(active.date)} · {active.time}</div>
          <div className="driver-trip-card">
            <div className="driver-trip-head">
              <div><h2>{active.patient||'Kunde'}</h2><p>{active.type} · {active.direction==='return'?'Rückfahrt':'Hinfahrt'}</p></div>
              <StatusPill status={active.status}/>{active.offlinePending&&<span>Auf diesem Gerät gespeichert · Übertragung offen</span>}
            </div>

            {active.wheelchair&&<div className="driver-care-note"><strong>Rollstuhlfahrt</strong><span>Bitte Fahrzeug und Einstieg entsprechend vorbereiten.</span></div>}

            <div className="address-route">
              <div className="route-point"><span>A</span><div><small>Abholung</small><strong>{active.from}</strong></div></div>
              <div className="route-line"/>
              <div className="route-point destination"><span>Z</span><div><small>Ziel</small><strong>{active.to}</strong></div></div>
            </div>

            <div className="driver-nav-actions">
              <button className={progressIndex<DRIVER_WORKFLOW.indexOf(TRIP_STATUS.ARRIVED)?'relevant':''} onClick={()=>window.open(mapUrl(active.from),'_blank','noopener,noreferrer')}><MapPin/><span>Zur Abholung navigieren</span></button>
              <button className={progressIndex>=DRIVER_WORKFLOW.indexOf(TRIP_STATUS.ARRIVED)?'relevant':''} onClick={()=>window.open(mapUrl(active.to),'_blank','noopener,noreferrer')}><Navigation/><span>Zum Ziel navigieren</span></button>
            </div>

            <div className="progress-track">
              {DRIVER_WORKFLOW.map((status,index)=><div key={status} className={index<=progressIndex?'done':''}><span/>{STATUS_LABELS[status]}</div>)}
            </div>

            {active.vehicleId&&active.vehicleId!==shiftState.shift?.vehicle_id&&<p className="users-error">Fahrzeug der Fahrt stimmt nicht mit deiner Schicht überein. Bitte das Büro kontaktieren.</p>}
            {nextAction&&<div className="driver-next-step">
              <button type="button" disabled={nextDisabled} className={'driver-next-button action-'+nextAction[0]} onClick={runNext}>
                {React.createElement(nextAction[2],{size:26,'aria-hidden':true})}
                <span>{busy?'Wird gesendet …':nextAction[1]}</span>
              </button>
              <small>Schritt {progressIndex+1} von {actions.length}</small>
            </div>}

            <div className="trip-meta">
              <div><span>Fahrer</span><strong>{user.name}</strong></div>
              <div><span>Fahrzeug</span><strong>{active.vehicle||'—'}</strong></div>
              <div><span>Status seit</span><strong>{statusTime(active)} Uhr</strong></div>
            </div>
          </div>
        </section>
      ):(
        <section className="empty-driver-state"><CheckCircle2/><h2>Aktuell keine aktive Fahrt</h2><p>Neue Zuweisungen vom Büro erscheinen automatisch hier.</p></section>
      )}

      {shownData.trips.filter(t => t.billingPayerType === 'private' && Number(t.privatePrice) > 0 &&
        (t.status === TRIP_STATUS.IN_PROGRESS || (t.status === TRIP_STATUS.COMPLETED &&
          Date.now() - Date.parse(t.completedAt) < 86400000)))
        .map(t => <SoloTripPayment key={t.id} trip={t} online={offline.enabled ? offline.online : navigator.onLine}/>)}

      <section className="driver-upcoming">
        <div className="section-title"><h2>Nächste Fahrten</h2><span>{upcoming.length} geplant</span></div>
        <div className="upcoming-list">
          {upcoming.length?upcoming.map(t=><div className="upcoming-card" key={t.id}>
            <div className="upcoming-time"><strong>{dateLabel(t.date)}</strong><span>{t.time}</span></div>
            <div><strong>{t.patient||'Kunde'}</strong><span>{t.type} · {t.to}</span></div>
            <StatusPill status={t.status}/>
          </div>):<div className="users-loading">Keine weiteren Fahrten geplant.</div>}
        </div>
      </section>
      </>}
    </main>
    {completing&&<DriverCompleteSheet trip={completing} online={deviceOnline} proofRequired={completing.billingPayerType!=='private'} upload={uploadProof}
      onComplete={()=>{if(active?.id!==completing.id){setError('Die Fahrt hat sich geändert. Bitte Auftrag prüfen.');return false;}return changeStatus(TRIP_STATUS.COMPLETED);}} onClose={()=>setCompleting(null)}/>}
  </div>;
}
