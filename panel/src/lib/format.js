// Dates in the panel are always shown in Istanbul time, with Turkish names and a 16.30 style clock.
const formatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parts(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new RangeError(`invalid date: ${iso}`);
  return Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
}

export function formatIstanbul(iso, style) {
  const p = parts(iso);
  const time = `${p.hour}.${p.minute}`;
  const date = `${Number(p.day)} ${p.month} ${p.year}`;
  if (style === 'meeting') return `${p.weekday} ${time}`;
  if (style === 'date') return date;
  if (style === 'datetime') return `${date} ${p.weekday} ${time}`;
  throw new RangeError(`unknown style: ${style}`);
}
