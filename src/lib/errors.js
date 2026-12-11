// Übersetzt technische Fehler in verständliche Hinweise für Büro und Fahrer.
// Fachliche Meldungen der eigenen Serverfunktionen (deutsch) bleiben unverändert;
// nur Browser-, Netzwerk-, Supabase- und Programmfehler werden ersetzt.

export const ERROR_TEXT = Object.freeze({
  offline: 'Keine Verbindung zum Server. Bitte Internetverbindung prüfen und erneut versuchen.',
  timeout: 'Der Server antwortet gerade nicht rechtzeitig. Bitte gleich erneut versuchen.',
  session: 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.',
  permission: 'Für diese Aktion fehlt die Berechtigung.',
  duplicate: 'Dieser Eintrag existiert bereits.',
  server: 'Der Server konnte die Anfrage nicht verarbeiten. Bitte erneut versuchen.',
  unexpected: 'Unerwarteter Fehler. Bitte Seite neu laden. Falls es erneut passiert, bitte das Büro informieren.'
});

const RULES = [
  [/failed to fetch|networkerror|network request failed|^load failed$|failed to send a request|err_internet_disconnected|^fetch failed$/i, 'offline'],
  [/timed? ?out|aborterror|signal is aborted|the operation was aborted/i, 'timeout'],
  [/jwt expired|invalid jwt|refresh token|auth session missing|session.*(expired|not found)/i, 'session'],
  [/row-level security|permission denied|not authorized|unauthorized/i, 'permission'],
  [/duplicate key value/i, 'duplicate'],
  [/non-2xx status code|edge function returned|internal server error|bad gateway|service unavailable|gateway timeout/i, 'server']
];

const PROGRAMMING_ERRORS = new Set(['TypeError', 'ReferenceError', 'SyntaxError', 'RangeError']);

export function userMessage(error, fallback = '') {
  if (!error) return fallback;
  const message = typeof error === 'string' ? error : String(error.message || '');
  for (const [pattern, key] of RULES) {
    if (pattern.test(message)) return ERROR_TEXT[key];
  }
  if (typeof error === 'object' && PROGRAMMING_ERRORS.has(error.name)) {
    if (typeof console !== 'undefined') console.error(error);
    return fallback || ERROR_TEXT.unexpected;
  }
  return message || fallback;
}
