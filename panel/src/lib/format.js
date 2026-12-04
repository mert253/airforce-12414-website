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

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// The Istanbul calendar date ('YYYY-MM-DD') of an instant. "Today" and "overdue" are decided on this,
// never on the UTC date, so a 23.30 meeting stays on its own day.
export function istanbulDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`invalid date: ${value}`);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).map(({ type, value: part }) => [type, part]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Whole calendar days from one 'YYYY-MM-DD' to another (positive when `to` is later).
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// '2027-01-12' -> '12 Ocak'
export function dayMonth(date) {
  const [, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}

export function formatIstanbul(iso, style) {
  const p = parts(iso);
  const time = `${p.hour}.${p.minute}`;
  const date = `${Number(p.day)} ${p.month} ${p.year}`;
  if (style === 'time') return time;
  if (style === 'meeting') return `${p.weekday} ${time}`;
  if (style === 'date') return date;
  if (style === 'long') return `${date}, ${p.weekday}`;
  if (style === 'datetime') return `${date} ${p.weekday} ${time}`;
  throw new RangeError(`unknown style: ${style}`);
}
