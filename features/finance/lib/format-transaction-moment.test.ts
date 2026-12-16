import { format } from 'date-fns';
import { enUS, ru } from 'date-fns/locale';
import { describe, expect, it } from 'vitest';
import { formatClockTime, formatTransactionMoment } from './format-transaction-moment';

function localTime(value: string): string {
  const instant = new Date(value);
  const hours = String(instant.getHours()).padStart(2, '0');
  const minutes = String(instant.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

describe('formatTransactionMoment', () => {
  it('shows the accounting date with the local creation time', () => {
    const createdAt = '2026-12-16T07:22:45.000Z';
    const dateLabel = format(new Date(2026, 11, 15), 'd MMM yyyy', { locale: ru });

    expect(formatTransactionMoment({ date: '2026-12-15', createdAt }, ru)).toBe(
      `${dateLabel}, ${localTime(createdAt)}`
    );
  });

  it('keeps the chosen date when creation falls on another local day', () => {
    const createdAt = '2026-12-16T21:05:00.000Z';
    const label = formatTransactionMoment({ date: '2026-12-16', createdAt }, enUS);

    expect(label.startsWith(format(new Date(2026, 11, 16), 'd MMM yyyy', { locale: enUS }))).toBe(
      true
    );
    expect(label.endsWith(localTime(createdAt))).toBe(true);
  });

  it('omits a time when the transaction has no creation timestamp', () => {
    const dateLabel = format(new Date(2026, 11, 16), 'd MMM yyyy', { locale: ru });

    expect(formatTransactionMoment({ date: '2026-12-16' }, ru)).toBe(dateLabel);
    expect(formatTransactionMoment({ date: '2026-12-16', createdAt: '2026-12-16' }, ru)).toBe(
      dateLabel
    );
    expect(formatTransactionMoment({ date: '2026-12-16', createdAt: 'not-a-date' }, ru)).toBe(
      dateLabel
    );
  });
});

describe('formatClockTime', () => {
  it('formats a timestamp as hours and minutes', () => {
    const createdAt = '2026-12-16T07:22:45.000Z';
    expect(formatClockTime(createdAt)).toBe(localTime(createdAt));
    expect(formatClockTime(new Date(createdAt))).toBe(localTime(createdAt));
    expect(formatClockTime(null)).toBeNull();
  });
});
