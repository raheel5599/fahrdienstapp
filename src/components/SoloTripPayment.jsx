import React, { useEffect, useRef, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { supabase } from '../lib/supabase.js';

const labels = {
  STARTING: 'Start unklar. Bitte Terminal und SumUp prüfen.',
  PENDING: 'Zahlung am Solo abschließen.',
  FAILED: 'Zahlung fehlgeschlagen.',
  CANCELLED: 'Zahlung abgebrochen.',
  SUCCESSFUL: 'Kartenzahlung dieser Fahrt zugeordnet.',
  REFUNDED: 'Kartenzahlung erstattet.',
};
const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export default function SoloTripPayment({ trip, online }) {
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingRequest = useRef(false);

  async function request(action) {
    if (!online || pendingRequest.current) return;
    pendingRequest.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await supabase.functions.invoke('manage-solo-payment', { body: { action, tripId: trip.id } });
      if (result.error) {
        const details = await result.error.context?.json?.().catch(() => null);
        throw Error(details?.error || 'Solo-Status konnte nicht geprüft werden.');
      }
      setPayment(result.data);
    } catch (failure) {
      setError(failure.message);
      if (action === 'start') setPayment(null);
    } finally {
      pendingRequest.current = false;
      setBusy(false);
    }
  }

  useEffect(() => { request('status'); }, [online, trip.id]);
  useEffect(() => {
    if (!online || payment?.status !== 'PENDING') return;
    const timer = setInterval(() => request('status'), 4000);
    return () => clearInterval(timer);
  }, [online, payment?.status, trip.id]);

  const status = payment?.status;
  const retry = ['FAILED', 'CANCELLED'].includes(status);
  const canStart = status === 'NONE' || retry;
  const amount = payment?.amountCents != null ? payment.amountCents / 100 : Number(trip.privatePrice);
  return <section className="upcoming-card">
    <div>
      <strong>Solo-Kartenzahlung · {euro.format(amount)}</strong>
      {status && labels[status] && <span role="status">{labels[status]}</span>}
      {error && <span role="alert">{error}</span>}
    </div>
    {!['SUCCESSFUL', 'REFUNDED'].includes(status) &&
      <button type="button" className="secondary-button" disabled={!online || busy}
        onClick={() => request(canStart ? 'start' : 'status')}>
        <CreditCard size={17}/> {canStart ? (retry ? 'Zahlung wiederholen' : 'Kartenzahlung starten') : 'Status prüfen'}
      </button>}
  </section>;
}
