export function getLocalLogDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftLocalLogDate(logDate: string, offsetDays: number): string {
  if (!Number.isInteger(offsetDays)) {
    throw new RangeError('Diary date offset must be an integer number of days.');
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(logDate);
  if (!match) throw new RangeError('Diary date must use YYYY-MM-DD format.');

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    throw new RangeError('Diary date must be a valid calendar date.');
  }

  date.setDate(date.getDate() + offsetDays);
  return getLocalLogDate(date);
}

export function formatLocalLogDate(logDate: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(logDate);
  if (!match) throw new RangeError('Diary date must use YYYY-MM-DD format.');
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (
    date.getFullYear() !== Number(match[1])
    || date.getMonth() !== Number(match[2]) - 1
    || date.getDate() !== Number(match[3])
  ) {
    throw new RangeError('Diary date must be a valid calendar date.');
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}
