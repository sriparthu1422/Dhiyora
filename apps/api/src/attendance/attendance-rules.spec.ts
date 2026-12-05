import {
  csvCell,
  csvLine,
  exportFileName,
  fromDbDate,
  isAfter,
  toDbDate,
} from './attendance-rules.js';

describe('attendance rules', () => {
  it('converts calendar dates to and from database dates without shifting the day', () => {
    const stored = toDbDate('2026-12-05');
    expect(stored.toISOString()).toBe('2026-12-05T00:00:00.000Z');
    expect(fromDbDate(stored)).toBe('2026-12-05');
    expect(() => toDbDate('2026-02-30')).toThrow();
  });

  it('compares calendar dates', () => {
    expect(isAfter('2026-12-06', '2026-12-05')).toBe(true);
    expect(isAfter('2026-12-05', '2026-12-05')).toBe(false);
  });

  describe('S10-5: CSV export', () => {
    it('quotes commas, quotes and line breaks', () => {
      expect(csvCell('plain')).toBe('plain');
      expect(csvCell('Doe, Jane')).toBe('"Doe, Jane"');
      expect(csvCell('said "hi"')).toBe('"said ""hi"""');
      expect(csvCell('two\nlines')).toBe('"two\nlines"');
    });

    it('stops spreadsheet formulas from running', () => {
      expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
      expect(csvCell('+1')).toBe("'+1");
      expect(csvCell('-2')).toBe("'-2");
      expect(csvCell('@cmd')).toBe("'@cmd");
      expect(csvLine(['2026-12-05', 'Asha', 'PRESENT'])).toBe('2026-12-05,Asha,PRESENT');
    });

    it('makes a safe file name', () => {
      expect(exportFileName('Science 8A / "Lab"', '2026-12-01', '2026-12-05')).toBe(
        'attendance-science-8a-lab-2026-12-01-to-2026-12-05.csv',
      );
      expect(exportFileName('हिंदी', '2026-12-01', '2026-12-05')).toBe(
        'attendance-class-2026-12-01-to-2026-12-05.csv',
      );
    });
  });
});
