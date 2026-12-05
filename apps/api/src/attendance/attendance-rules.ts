import { parseCalendarDate } from '@dhiyora/validation';

/** `YYYY-MM-DD` → the value stored in a `@db.Date` column. */
export function toDbDate(day: string): Date {
  const time = parseCalendarDate(day);
  if (time === null) throw new Error(`Not a calendar date: ${day}`);
  return new Date(time);
}

/** A `@db.Date` value → `YYYY-MM-DD`. */
export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` strings compare correctly as text. */
export function isAfter(day: string, other: string): boolean {
  return day > other;
}

/**
 * One CSV cell (RFC 4180). Cells that a spreadsheet would run as a formula (starting with =, +, -,
 * @, tab or carriage return) get a leading apostrophe, so an exported note cannot run commands.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvLine(cells: string[]): string {
  return cells.map(csvCell).join(',');
}

/** A file name from the class name: letters, digits and dashes only. */
export function exportFileName(className: string, from: string, to: string): string {
  const slug =
    className
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .toLowerCase()
      .slice(0, 60) || 'class';
  return `attendance-${slug}-${from}-to-${to}.csv`;
}
