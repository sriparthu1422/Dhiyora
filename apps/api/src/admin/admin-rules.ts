import type { AttendanceStatus, AttendanceTotals, AuthUser, AuthUserRole } from '@dhiyora/types';
import { addDays, parseCalendarDate } from '@dhiyora/validation';
import { can, isPlatformAdmin } from '../access/permissions.js';
import type { PermissionKey } from '../database/permission-catalogue.js';

/** Pure rules for the admin dashboard (Sprint 11, ADR 0013). */

/**
 * S11-1: the schools in which the actor holds `permission` as an administrator; `'all'` for the
 * platform administrator.
 */
export function schoolsAdministered(
  actor: Pick<AuthUser, 'roles' | 'status'>,
  permission: PermissionKey,
): 'all' | string[] {
  if (actor.status !== 'ACTIVE') return [];
  if (isPlatformAdmin(actor) && can(actor, permission)) return 'all';
  return [
    ...new Set(
      actor.roles
        .filter((r) => r.role === 'ADMIN' && r.schoolId !== null)
        .map((r) => r.schoolId as string)
        .filter((schoolId) => can(actor, permission, schoolId)),
    ),
  ];
}

export type AccountDecision =
  { allowed: true } | { allowed: false; reason: 'self' | 'platform-admin' | 'other-school' };

/**
 * S11-2: whether the actor may suspend or reactivate the account. Suspension blocks the whole
 * account, so a school administrator may act only when every role of the person is in a school
 * they administer. Nobody acts on their own account or on a platform administrator.
 */
export function accountDecision(
  actor: Pick<AuthUser, 'id' | 'roles' | 'status'>,
  target: { id: string; roles: Pick<AuthUserRole, 'role' | 'schoolId'>[] },
): AccountDecision {
  if (target.id === actor.id) return { allowed: false, reason: 'self' };
  if (isPlatformAdmin(target)) return { allowed: false, reason: 'platform-admin' };
  const scope = schoolsAdministered(actor, 'user.suspend');
  if (scope === 'all') return { allowed: true };
  const inScope = target.roles.every((r) => r.schoolId !== null && scope.includes(r.schoolId));
  return inScope && target.roles.length > 0
    ? { allowed: true }
    : { allowed: false, reason: 'other-school' };
}

// ── Dates in the school's time zone ────────────────────────────────────

/** How far the zone is ahead of UTC at `instant`, in milliseconds. */
function zoneOffsetMs(timezone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant a calendar day (`YYYY-MM-DD`) starts in the time zone. */
export function startOfDayIn(day: string, timezone: string): Date {
  const midnightUtc = parseCalendarDate(day);
  if (midnightUtc === null) throw new Error(`Not a calendar date: ${day}`);
  // Twice, so a day on which the clocks change still lands on local midnight.
  const guess = midnightUtc - zoneOffsetMs(timezone, new Date(midnightUtc));
  return new Date(midnightUtc - zoneOffsetMs(timezone, new Date(guess)));
}

/** `[start, end)` instants of the period `from`–`to` (inclusive days) in the time zone. */
export function periodIn(from: string, to: string, timezone: string): { gte: Date; lt: Date } {
  return { gte: startOfDayIn(from, timezone), lt: startOfDayIn(addDays(to, 1), timezone) };
}

// ── Numbers and files ──────────────────────────────────────────────────

/** Attendance totals from counts per status (S10-4: present and late attend; excused left out). */
export function totalsOf(counts: Partial<Record<AttendanceStatus, number>>): AttendanceTotals {
  const present = counts.PRESENT ?? 0;
  const absent = counts.ABSENT ?? 0;
  const late = counts.LATE ?? 0;
  const excused = counts.EXCUSED ?? 0;
  const attended = present + late;
  const counted = attended + absent;
  return { present, absent, late, excused, attended, counted, rate: percent(attended, counted) };
}

/** Adds one status count into a running tally. */
export function addCount(
  tally: Partial<Record<AttendanceStatus, number>>,
  status: AttendanceStatus,
  count: number,
): void {
  tally[status] = (tally[status] ?? 0) + count;
}

/** Whole-number percentage, or null when nothing counts. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** Mean of whole-number percentages, ignoring nulls. */
export function meanPercent(values: (number | null)[]): number | null {
  const counted = values.filter((v): v is number => v !== null);
  if (counted.length === 0) return null;
  return Math.round(counted.reduce((sum, v) => sum + v, 0) / counted.length);
}

/** `<kind>-<name>[-<from>-to-<to>].csv` with letters, digits and dashes only. */
export function reportFileName(kind: string, name: string, from?: string, to?: string): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .toLowerCase()
      .slice(0, 60) || 'school';
  return from && to ? `${kind}-${slug}-${from}-to-${to}.csv` : `${kind}-${slug}.csv`;
}

/** U+FEFF, written as a code so it stays visible in the source. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** The CSV body: a byte-order mark (names in any script open correctly) and CRLF lines. */
export function csvDocument(lines: string[]): string {
  return BYTE_ORDER_MARK + lines.join('\r\n') + '\r\n';
}
