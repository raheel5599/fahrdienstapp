import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BadgeEuro, Car, CheckCircle2, ChevronRight, ClipboardList, MessageSquareText, ReceiptText, Route, UsersRound } from 'lucide-react';
import { PERMISSIONS } from '../auth/permissions.js';
import { buildOfficeTasks } from '../lib/officeTasks.js';
import { isRemoteBackendConfigured } from '../config/backend.js';
import { messagesApi } from '../data/messages.js';

const GROUP_ICONS = {
  Disposition: Route,
  Abrechnung: BadgeEuro,
  Rechnungen: ReceiptText,
  Kunden: UsersRound,
  Fuhrpark: Car,
  Nachrichten: MessageSquareText
};

const UNREAD_REFRESH_MS = 60000;

function useUnreadMessages(enabled) {
  const [unread, setUnread] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      messagesApi.list(0)
        .then(inbox => { if (alive) setUnread(Number(inbox?.unread ?? (inbox?.threads || []).reduce((sum, t) => sum + Number(t.unread || 0), 0))); })
        .catch(() => { if (alive) setUnread(null); });
    };
    load();
    const timer = window.setInterval(load, UNREAD_REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [enabled]);
  return unread;
}

/**
 * Was ist heute zu tun? Jede Zeile führt per Klick direkt an die richtige Stelle.
 */
export default function TaskList({ can, counts, trips, billingCases, invoices, vehicles, drivers, clients, loading = false, incomplete = false, onOpen, unreadMessages: unreadOverride, now }) {
  const unreadLoaded = useUnreadMessages(unreadOverride === undefined && isRemoteBackendConfigured && can(PERMISSIONS.MESSAGES_USE));
  const unreadMessages = unreadOverride === undefined ? unreadLoaded : unreadOverride;
  const [clock, setClock] = useState(() => now || new Date());
  useEffect(() => {
    if (now) return undefined;
    const timer = window.setInterval(() => setClock(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, [now]);

  const tasks = useMemo(() => buildOfficeTasks({
    can, counts, permissions: PERMISSIONS, trips, billingCases, invoices, vehicles, drivers, clients, unreadMessages, now: now || clock
  }), [can, counts, trips, billingCases, invoices, vehicles, drivers, clients, unreadMessages, now, clock]);

  const urgent = tasks.filter(task => task.tone === 'danger').length;

  return <section className="panel task-list" aria-labelledby="task-list-title">
    <header className="task-list-head">
      <div className="task-list-heading">
        <ClipboardList size={19} aria-hidden="true"/>
        <h2 id="task-list-title">Heute zu tun</h2>
      </div>
      {!loading && tasks.length > 0 && <span className={`task-list-summary${urgent ? ' urgent' : ''}`}>
        {urgent ? `${urgent} dringend · ` : ''}{tasks.length} {tasks.length === 1 ? 'Aufgabe' : 'Aufgaben'}
      </span>}
    </header>

    {loading && !tasks.length ? <p className="task-list-empty" role="status">Aufgaben werden ermittelt …</p>
      : !tasks.length && incomplete ? <p className="task-list-empty" role="status">Einige Daten konnten nicht geladen werden. Die Aufgabenliste ist deshalb gerade unvollständig.</p>
      : !tasks.length ? <div className="task-list-done" role="status">
        <CheckCircle2 size={22} aria-hidden="true"/>
        <div><strong>Alles erledigt</strong><span>Keine offenen Aufgaben für heute.</span></div>
      </div>
      : <ul className="task-items">
        {tasks.map(task => {
          const Icon = task.tone === 'danger' ? AlertTriangle : (GROUP_ICONS[task.group] || ClipboardList);
          return <li key={task.id}>
            <button type="button" className={`task-item task-item--${task.tone}`} data-task={task.id} aria-label={`${task.title}${task.detail ? ` (${task.detail})` : ''}: ${task.action.label}`} onClick={() => onOpen(task.action.target)}>
              <span className="task-icon" aria-hidden="true"><Icon size={18}/></span>
              <span className="task-text">
                <span className="task-group">{task.group}</span>
                <strong>{task.title}</strong>
                {task.detail && <small>{task.detail}</small>}
              </span>
              <span className="task-action">{task.action.label}<ChevronRight size={16} aria-hidden="true"/></span>
            </button>
          </li>;
        })}
      </ul>}
    {incomplete && tasks.length > 0 && <p className="task-list-note" role="status">Einige Daten konnten nicht geladen werden. Es können weitere Aufgaben fehlen.</p>}
  </section>;
}
