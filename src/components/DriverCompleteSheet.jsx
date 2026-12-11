import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, PenLine, Trash2, WifiOff, X } from 'lucide-react';
import SignaturePad from './SignaturePad.jsx';
import SwipeConfirm from './SwipeConfirm.jsx';
import { prepareProofImage } from '../lib/proofImage.js';
import { userMessage } from '../lib/errors.js';

const MAX_PHOTOS = 4;

/**
 * Abschluss einer Fahrt: optional Transportschein fotografieren und Unterschrift einholen,
 * dann per Wischen beenden. Belege werden vor der Statusmeldung hochgeladen; ohne Empfang
 * kann die Fahrt trotzdem beendet werden (Beleg dann im Büro abgeben).
 */
export default function DriverCompleteSheet({ trip, online, proofRequired, upload, onComplete, onClose }) {
  const [photos, setPhotos] = useState([]);
  const [signing, setSigning] = useState(false);
  const [signed, setSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [uploadFailed, setUploadFailed] = useState(false);
  const signatureRef = useRef(null);
  const fileRef = useRef(null);
  const canCapture = proofRequired && online && Boolean(trip.customerId) && typeof upload === 'function';

  const uploaded = useRef(new Set());
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach(p => URL.revokeObjectURL(p.preview)), []);
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function addPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      const prepared = await prepareProofImage(file, { name: `transportschein-${photos.length + 1}.jpg` });
      setPhotos(list => [...list, { file: prepared, preview: URL.createObjectURL(prepared) }]);
    } catch (e) { setError(userMessage(e)); }
  }

  function removePhoto(index) {
    setPhotos(list => {
      URL.revokeObjectURL(list[index].preview);
      return list.filter((_, i) => i !== index);
    });
  }

  async function finish({ skipUpload = false } = {}) {
    setBusy(true); setError(''); setUploadFailed(false);
    try {
      if (canCapture && !skipUpload) {
        const files = photos.map((p, i) => ({ key: p.preview, file: p.file, title: `Transportschein ${trip.patient || ''} ${trip.date}${photos.length > 1 ? ` (${i + 1})` : ''}`.trim() }));
        if (signing && signed && signatureRef.current && !uploaded.current.has('signature')) files.push({ key: 'signature', file: await signatureRef.current.toFile('unterschrift.png'), title: `Unterschrift ${trip.patient || 'Patient'} ${trip.date}`.trim() });
        const pending = files.filter(item => !uploaded.current.has(item.key));
        for (const [index, item] of pending.entries()) {
          setProgress(`Beleg ${index + 1} von ${pending.length} wird übertragen …`);
          await upload(item.file, { customerId: trip.customerId, tripId: trip.id, title: item.title });
          uploaded.current.add(item.key);
        }
      }
      setProgress('Fahrt wird beendet …');
      const ok = await onComplete();
      if (ok !== false) onClose();
    } catch (e) {
      setError(`${userMessage(e, 'Beleg konnte nicht übertragen werden.')} Du kannst es erneut versuchen oder die Fahrt ohne Beleg beenden.`);
      setUploadFailed(true);
    } finally {
      setBusy(false); setProgress('');
    }
  }

  const proofCount = photos.length + (signing && signed ? 1 : 0);

  return <div className="modal-layer driver-sheet-layer">
    <button type="button" className="modal-backdrop" aria-label="Schließen" disabled={busy} onClick={onClose}/>
    <section role="dialog" aria-modal="true" aria-labelledby="driver-complete-title" className="driver-sheet">
      <header className="driver-sheet-head">
        <div><p className="eyebrow">FAHRT BEENDEN</p><h2 id="driver-complete-title">{trip.patient || 'Kunde'}</h2><p>{trip.to}</p></div>
        <button type="button" className="icon-button" aria-label="Schließen" disabled={busy} onClick={onClose}><X/></button>
      </header>

      {proofRequired && !online && <div className="driver-sheet-note"><WifiOff size={18} aria-hidden="true"/><span>Kein Empfang: Die Fahrt wird auf dem Gerät gespeichert. Transportschein bitte im Büro abgeben.</span></div>}

      {canCapture && <div className="driver-proof">
        <h3>Belege <small>optional</small></h3>
        <div className="driver-proof-actions">
          <button type="button" className="driver-proof-button" disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => fileRef.current?.click()}>
            <Camera size={22} aria-hidden="true"/><span>Transportschein fotografieren</span>
          </button>
          <button type="button" className={`driver-proof-button${signing ? ' active' : ''}`} aria-pressed={signing} disabled={busy} onClick={() => setSigning(v => !v)}>
            <PenLine size={22} aria-hidden="true"/><span>{signing ? 'Unterschrift entfernen' : 'Unterschrift Patient'}</span>
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={addPhoto} aria-label="Foto des Transportscheins"/>
        {photos.length > 0 && <ul className="driver-proof-thumbs">
          {photos.map((photo, index) => <li key={photo.preview}>
            <img src={photo.preview} alt={`Transportschein Foto ${index + 1}`}/>
            <button type="button" aria-label={`Foto ${index + 1} entfernen`} disabled={busy} onClick={() => removePhoto(index)}><Trash2 size={15}/></button>
          </li>)}
        </ul>}
        {signing && <SignaturePad ref={signatureRef} label="Unterschrift Patient" onChange={setSigned} disabled={busy}/>}
      </div>}

      {error && <div className="users-error" role="alert">{error}</div>}
      {progress && <p className="driver-sheet-progress" role="status">{progress}</p>}

      <div className="driver-sheet-confirm">
        {proofCount > 0 && !busy && <p className="driver-sheet-summary"><CheckCircle2 size={16} aria-hidden="true"/> {proofCount} {proofCount === 1 ? 'Beleg wird' : 'Belege werden'} mit übertragen</p>}
        <SwipeConfirm label="Fahrt beenden" busyLabel="Bitte warten …" disabled={busy} onConfirm={() => finish()}/>
        {uploadFailed && <button type="button" className="secondary-button" disabled={busy} onClick={() => finish({ skipUpload: true })}>Ohne Beleg beenden</button>}
      </div>
    </section>
  </div>;
}
