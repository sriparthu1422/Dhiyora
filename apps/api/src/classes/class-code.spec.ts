import { CLASS_CODE_ALPHABET, joinClassSchema } from '@dhiyora/validation';
import { generateClassCode } from './class-code.js';

describe('generateClassCode (CLS-02)', () => {
  it('returns 8 characters from the class-code alphabet', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateClassCode();
      expect(code).toHaveLength(8);
      for (const ch of code) expect(CLASS_CODE_ALPHABET).toContain(ch);
      // Every generated code is accepted by the join form's validation.
      expect(joinClassSchema.parse({ code }).code).toBe(code);
    }
  });

  it('draws every character from the random source', () => {
    const calls: number[] = [];
    const code = generateClassCode((max) => {
      calls.push(max);
      return calls.length - 1;
    });
    expect(calls).toEqual(Array(8).fill(CLASS_CODE_ALPHABET.length));
    expect(code).toBe(CLASS_CODE_ALPHABET.slice(0, 8));
  });

  it('produces different codes (no fixed or repeating sequence)', () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateClassCode()));
    expect(codes.size).toBe(500);
  });
});
