import { randomInt } from 'node:crypto';
import { CLASS_CODE_ALPHABET, CLASS_CODE_LENGTH } from '@dhiyora/validation';

/**
 * A new random class code (CLS-02): 8 characters from a 32-character alphabet without look-alike
 * characters, drawn with a cryptographically secure generator (32^8 ≈ 1.1 × 10^12 codes).
 * Uniqueness is enforced by the database (`Class.classCode` is unique); callers retry on a clash.
 */
export function generateClassCode(random: (max: number) => number = randomInt): string {
  let code = '';
  for (let i = 0; i < CLASS_CODE_LENGTH; i += 1) {
    code += CLASS_CODE_ALPHABET[random(CLASS_CODE_ALPHABET.length)];
  }
  return code;
}

/** How many times to retry when a generated code is already taken. */
export const CLASS_CODE_ATTEMPTS = 5;
