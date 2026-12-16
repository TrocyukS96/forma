import { format, type Locale } from 'date-fns';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatClockTime(value: string | Date | null | undefined): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && ISO_DATE.test(value)) return null;

  const instant = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  return format(instant, 'HH:mm');
}

export function formatTransactionMoment(
  transaction: { date: string; createdAt?: string | null },
  locale: Locale
): string {
  const match = ISO_DATE.exec(transaction.date.slice(0, 10));
  const dateLabel = match
    ? format(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])), 'd MMM yyyy', {
        locale,
      })
    : transaction.date;
  const time = formatClockTime(transaction.createdAt);
  return time ? `${dateLabel}, ${time}` : dateLabel;
}
