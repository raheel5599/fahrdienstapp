// Einheitliche deutsche Datumsanzeige (TT.MM.JJJJ) für Werte aus Datenbank und Formularen.
// Bereits formatierte oder unbekannte Werte werden unverändert zurückgegeben.
const berlinDay = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });

export function formatDate(value, empty = '—') {
  if (value === null || value === undefined || value === '') return empty;
  const text = String(value);
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (plain) return `${plain[3]}.${plain[2]}.${plain[1]}`;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return berlinDay.format(parsed);
  }
  return text;
}
