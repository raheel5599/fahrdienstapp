import React from 'react';
import { BadgeEuro, CheckCircle2, ClipboardList, FileText, Send } from 'lucide-react';

const stages = [
  { id: 'cases', label: 'Durchgeführt · zu prüfen', description: 'Offene Angaben und Belege', icon: ClipboardList, tone: 'review' },
  { id: 'ready', label: 'Bereit', description: 'Für die Rechnung freigegeben', icon: CheckCircle2, tone: 'ready' },
  { id: 'issued', label: 'Rechnung erstellt', description: 'Fälle mit offener Rechnung', icon: FileText, tone: 'issued' },
  { id: 'history', label: 'Versand & Rückmeldungen', description: 'Lieferungen und Exportverlauf', icon: Send, tone: 'history' },
  { id: 'paid', label: 'Bezahlt', description: 'Fälle mit bezahlter Rechnung', icon: BadgeEuro, tone: 'ready' },
];

export default function BillingPipeline({ view, counts, loading, checkingDocuments, documentError, disabled, onSelect }) {
  return <nav className="billing-pipeline" aria-label="Abrechnungspipeline">
    {stages.map(({id, label, description, icon: Icon, tone}) => {
      const current = view === id;
      const countPending = loading || ((checkingDocuments || documentError) && ['cases', 'ready'].includes(id));
      return <button key={id} type="button" className={`billing-stage billing-stage--${tone}`}
        aria-pressed={current} disabled={disabled} onClick={() => onSelect(id)}>
        <span className="billing-stage-title"><Icon size={17} aria-hidden="true"/>{label}</span>
        {id !== 'history' && <strong aria-label={countPending?'Anzahl derzeit nicht verfügbar':undefined}>
          {countPending ? '—' : counts[id]}
        </strong>}
        <span className="billing-stage-description">{description}</span>
      </button>;
    })}
  </nav>;
}

export function BillingCheckpoints({ item, check, error, needsKm, stateLabel, showReview }) {
  const points = [];
  if (item.payer_type === 'insurer') {
    if (check?.complete) points.push(['complete', 'Belege geprüft']);
    else if (!check) points.push(['pending', error ? 'Belegstatus nicht verfügbar' : 'Belegstatus wird geladen']);
    else {
      const has = kind => check.candidates?.some(candidate => candidate.kind === kind);
      if (Array.isArray(check.candidates)) {
        if (!has('prescription')) points.push(['blocked', 'Verordnung fehlt']);
        if (check.selection?.approvalRequired === true && !has('approval')) points.push(['blocked', 'Genehmigung fehlt']);
        if (!has('transport_proof')) points.push(['blocked', 'Transportnachweis fehlt']);
      }
      for (const issue of check.issues || []) {
        if (!points.some(([, label]) => issue.startsWith(label))) points.push(['pending', issue]);
      }
    }
  }
  if (needsKm) points.push(['warning', 'Kilometer bei positivem Fahrpreis prüfen']);
  if (showReview && item.review_message && !points.some(([, label]) => label === item.review_message)) {
    points.push(['warning', item.review_message]);
  }
  return <div data-label="Prüfpunkte">
    <strong>{stateLabel}</strong>
    {points.length > 0 && <ul className="billing-checkpoints">
      {points.map(([tone, label]) => <li key={label} className={`billing-checkpoint billing-checkpoint--${tone}`}>
        <span aria-hidden="true">{{complete:'✓', blocked:'×', warning:'!', pending:'·'}[tone]}</span> {label}
      </li>)}
    </ul>}
  </div>;
}
