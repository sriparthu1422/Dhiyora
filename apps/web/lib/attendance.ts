import type { AttendanceStatus, AttendanceTotals } from '@dhiyora/types';

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  PRESENT: 'Present',
  ABSENT: 'Absent',
  LATE: 'Late',
  EXCUSED: 'Excused',
};

/** "92%" or "—" when no day counts yet (S10-4). */
export function rateText(totals: Pick<AttendanceTotals, 'rate'>): string {
  return totals.rate === null ? '—' : `${totals.rate}%`;
}

/** "11 of 12 days attended" — excused days are not counted. */
export function attendedText(totals: Pick<AttendanceTotals, 'attended' | 'counted'>): string {
  return `${totals.attended} of ${totals.counted} day${totals.counted === 1 ? '' : 's'} attended`;
}

/** A calendar date (`YYYY-MM-DD`) for people: "Sat, 5 Dec 2026". The date is not shifted. */
export function dayText(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** "Just now", "5 min ago", "3 h ago", or the date. */
export function agoText(iso: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
