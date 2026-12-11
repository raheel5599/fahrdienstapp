// Aufgabenliste für das Büro-Dashboard.
// Berechnet aus bereits geladenen Daten, was heute zu tun ist. Jede Aufgabe hat ein Ziel,
// zu dem der Klick führt. Reine Funktion ohne Seiteneffekte, damit sie testbar bleibt.
import { TRIP_STATUS } from '../domain/trips.js';
import { ownShareInvoice } from './patientReminders.js';

export const TASK_TONES = Object.freeze({ DANGER: 'danger', WARN: 'warn', INFO: 'info' });

const DAY_MS = 86400000;
const ACTIVE_TRIP = [TRIP_STATUS.OPEN, TRIP_STATUS.PLANNED];

export function addDays(day, days) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function berlinToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function berlinMinutes(now = new Date()) {
  const [hours, minutes] = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(now).split(':').map(Number);
  return hours * 60 + minutes;
}

const toMinutes = time => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);

/**
 * @param {object} input
 * @param {(permission: string) => boolean} input.can  Berechtigungsprüfung der angemeldeten Rolle
 * @param {object} input.permissions                  PERMISSIONS-Konstanten
 * @param {Array}  [input.trips]                      Disposition (mapTrip-Format)
 * @param {Array}  [input.billingCases]               trip_billing_cases
 * @param {Array}  [input.invoices]                   invoices
 * @param {Array}  [input.vehicles] [input.drivers] [input.clients]
 * @param {number|null} [input.unreadMessages]        ungelesene Nachrichten, null = unbekannt
 * @param {Date}   [input.now]
 */
export function buildOfficeTasks({
  can, permissions: P, trips = [], billingCases = [], invoices = [], vehicles = [], drivers = [], clients = [],
  counts, unreadMessages = null, now = new Date(), lateAfterMinutes = 15, expiryWarningDays = 30, authorizationWarningDays = 14,
  insurerOverdueDays = 45
}) {
  const today = berlinToday(now);
  const tomorrow = addDays(today, 1);
  const nowMinutes = berlinMinutes(now);
  const tasks = [];
  const add = task => { if (task.count > 0) tasks.push(task); };

  if (can(P.TRIPS_MANAGE)) {
    const unassigned = trips.filter(t => (t.date === today || t.date === tomorrow) && ACTIVE_TRIP.includes(t.status) && !t.driverId && !t.driver);
    const unassignedToday = unassigned.filter(t => t.date === today).length;
    add({
      id: 'trips-unassigned', group: 'Disposition', tone: unassignedToday ? TASK_TONES.DANGER : TASK_TONES.WARN,
      count: unassigned.length, title: `${plural(unassigned.length, 'Fahrt', 'Fahrten')} ohne Fahrer`,
      detail: [unassignedToday && `${unassignedToday} heute`, unassigned.length - unassignedToday && `${unassigned.length - unassignedToday} morgen`].filter(Boolean).join(' · '),
      action: { label: 'Zuweisen', target: { page: 'disposition' } }
    });

    const late = trips.filter(t => {
      if (t.date !== today || t.status !== TRIP_STATUS.PLANNED || !(t.driverId || t.driver)) return false;
      const start = toMinutes(t.time);
      return start !== null && nowMinutes - start >= lateAfterMinutes;
    });
    add({
      id: 'trips-late', group: 'Disposition', tone: TASK_TONES.DANGER, count: late.length,
      title: `${plural(late.length, 'Fahrt hat', 'Fahrten haben')} noch nicht begonnen`,
      detail: `Abholzeit seit über ${lateAfterMinutes} Minuten vorbei, Fahrer hat nicht losgemeldet`,
      action: { label: 'Nachfassen', target: { page: 'disposition' } }
    });
  }

  if (can(P.BILLING_MANAGE)) {
    const openCase = c => !c.invoice_id && !['completed', 'invoiced'].includes(c.billing_status);
    const insured = counts?.insured ?? billingCases.filter(c => c.payer_type === 'insurer' && openCase(c)).length;
    const ready = counts?.ready ?? billingCases.filter(c => c.payer_type === 'insurer' && openCase(c) && c.billing_status === 'ready').length;
    add({
      id: 'billing-insurer', group: 'Abrechnung', tone: TASK_TONES.WARN, count: insured,
      title: `${plural(insured, 'Kassenfahrt', 'Kassenfahrten')} abrechnen`,
      detail: [insured - ready && `${insured - ready} zu prüfen`, ready && `${ready} freigegeben`].filter(Boolean).join(' · '),
      action: { label: 'Prüfen', target: { page: 'abrechnung', view: 'cases' } }
    });

    const privateOpen = counts?.privateOpen ?? billingCases.filter(c => c.payer_type === 'private' && openCase(c) && !c.receipt_id).length;
    add({
      id: 'billing-private', group: 'Abrechnung', tone: TASK_TONES.INFO, count: privateOpen,
      title: `${plural(privateOpen, 'Privatfahrt', 'Privatfahrten')} ohne Rechnung oder Quittung`,
      detail: 'Abgeschlossene Fahrten, die noch berechnet werden müssen',
      action: { label: 'Abrechnen', target: { page: 'abrechnung', view: 'private' } }
    });

    const insurerOverdue = counts?.insurerOverdue ?? invoices.filter(i => i.document_type === 'invoice' && i.payer_type === 'insurer' && i.status === 'open'
      && i.issue_date && daysBetween(i.issue_date, today) > insurerOverdueDays).length;
    add({
      id: 'invoices-insurer-overdue', group: 'Abrechnung', tone: TASK_TONES.WARN, count: insurerOverdue,
      title: `${plural(insurerOverdue, 'Kassenrechnung', 'Kassenrechnungen')} seit über ${insurerOverdueDays} Tagen offen`,
      detail: 'Zahlungseingang prüfen oder bei der Kasse nachfragen',
      action: { label: 'Ansehen', target: { page: 'abrechnung', view: 'issued' } }
    });
  }

  if (can(P.INVOICES_MANAGE)) {
    const overdue = counts?.ownOverdue ?? invoices.filter(i => ownShareInvoice(i) && i.status === 'open' && Number(i.gross_total) > 0 && i.due_date && i.due_date < today).length;
    add({
      id: 'invoices-own-share-overdue', group: 'Rechnungen', tone: TASK_TONES.WARN, count: overdue,
      title: `${plural(overdue, 'Eigenanteilsrechnung', 'Eigenanteilsrechnungen')} überfällig`,
      detail: 'Zahlung prüfen oder Erinnerung vorbereiten',
      action: { label: 'Erinnern', target: { page: 'rechnungen', view: 'reminders' } }
    });
  }

  if (can(P.CUSTOMERS_MANAGE)) {
    const upcomingCustomers = new Set(trips.filter(t => t.date >= today && ACTIVE_TRIP.includes(t.status)).map(t => t.customerId));
    const limit = addDays(today, authorizationWarningDays);
    let expiring = counts?.expiring ?? 0, expired = counts?.expired ?? 0;
    for (const client of counts ? [] : clients) {
      if (client.active === false) continue;
      for (const auth of client.authorizations || []) {
        if (!auth.valid_until || auth.archived_at || auth.active === false) continue;
        if (auth.valid_until < today) { if (upcomingCustomers.has(client.id)) expired++; }
        else if (auth.valid_until <= limit) expiring++;
      }
    }
    add({
      id: 'customers-authorizations', group: 'Kunden', tone: expired ? TASK_TONES.DANGER : TASK_TONES.WARN, count: expired + expiring,
      title: `${plural(expired + expiring, 'Genehmigung läuft', 'Genehmigungen laufen')} ab`,
      detail: [expired && `${expired} abgelaufen trotz geplanter Fahrten`, expiring && `${expiring} in den nächsten ${authorizationWarningDays} Tagen`].filter(Boolean).join(' · '),
      action: { label: 'Kunden öffnen', target: { page: 'kunden' } }
    });
  }

  const limit = addDays(today, expiryWarningDays);
  if (can(P.VEHICLES_MANAGE)) {
    let due = 0, overdue = 0;
    for (const vehicle of vehicles) {
      if (vehicle.active === false) continue;
      for (const date of [vehicle.tuvDue ?? vehicle.tuv_due, vehicle.serviceDue ?? vehicle.service_due]) {
        if (!date) continue;
        if (date < today) overdue++;
        else if (date <= limit) due++;
      }
    }
    add({
      id: 'vehicles-due', group: 'Fuhrpark', tone: overdue ? TASK_TONES.DANGER : TASK_TONES.INFO, count: due + overdue,
      title: `${plural(due + overdue, 'Fahrzeugtermin', 'Fahrzeugtermine')} (TÜV/Wartung)`,
      detail: [overdue && `${overdue} überfällig`, due && `${due} in den nächsten ${expiryWarningDays} Tagen`].filter(Boolean).join(' · '),
      action: { label: 'Fahrzeuge', target: { page: 'fahrzeuge' } }
    });
  }

  if (can(P.DRIVERS_MANAGE)) {
    const expiryOf = d => d.licenseExpiry ?? d.license_expiry;
    const expiring = drivers.filter(d => d.active !== false && expiryOf(d) && expiryOf(d) <= limit);
    const expired = expiring.filter(d => expiryOf(d) < today).length;
    add({
      id: 'drivers-license', group: 'Fuhrpark', tone: expired ? TASK_TONES.DANGER : TASK_TONES.INFO, count: expiring.length,
      title: `${plural(expiring.length, 'Führerschein läuft', 'Führerscheine laufen')} ab`,
      detail: [expired && `${expired} abgelaufen`, expiring.length - expired && `${expiring.length - expired} in den nächsten ${expiryWarningDays} Tagen`].filter(Boolean).join(' · '),
      action: { label: 'Fahrer', target: { page: 'fahrer' } }
    });
  }

  if (can(P.MESSAGES_USE) && Number(unreadMessages) > 0) {
    add({
      id: 'messages-unread', group: 'Nachrichten', tone: TASK_TONES.INFO, count: Number(unreadMessages),
      title: `${plural(Number(unreadMessages), 'ungelesene Nachricht', 'ungelesene Nachrichten')} von Fahrern`,
      detail: 'Im Funk & Nachrichten-Bereich beantworten',
      action: { label: 'Lesen', target: { page: 'nachrichten' } }
    });
  }

  const rank = { danger: 0, warn: 1, info: 2 };
  return tasks.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
