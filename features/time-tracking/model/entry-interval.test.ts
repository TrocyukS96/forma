import { describe, expect, it } from 'vitest';
import { recentInterval, resolveEntryTime } from './entry-interval';

describe('manual entry times', () => {
  it('uses the local date even when UTC is already tomorrow', () => {
    expect(recentInterval(new Date('2026-06-17T02:45:12Z'), 'America/New_York')).toEqual({
      start: { date: '2026-06-16', time: '22:15' },
      end: { date: '2026-06-16', time: '22:45' },
    });
  });

  it('keeps both dates on today in the first half hour', () => {
    expect(recentInterval(new Date('2026-06-16T21:08:00Z'), 'Europe/Moscow')).toEqual({
      start: { date: '2026-06-17', time: '00:00' },
      end: { date: '2026-06-17', time: '00:08' },
    });
  });

  it('preserves seconds and the correct occurrence of a repeated hour when unchanged', () => {
    const original = '2026-11-01T06:17:36.172Z';
    expect(resolveEntryTime('2026-11-01', '01:17', 'America/New_York', original))
      .toEqual({ status: 'ok', instant: new Date(original) });
  });

  it('resolves changed dates and times in the selected zone', () => {
    expect(resolveEntryTime('2026-06-17', '13:20', 'Europe/Moscow', '2026-06-16T09:00:13Z'))
      .toEqual({ status: 'ok', instant: new Date('2026-06-17T10:20:00Z') });
  });

  it('still requires an explicit offset for a newly selected repeated hour', () => {
    expect(resolveEntryTime('2026-11-01', '01:30', 'America/New_York').status).toBe('ambiguous');
  });
});
