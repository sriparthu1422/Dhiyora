import { describe, expect, it } from 'vitest';
import { actionText, auditValueText, pageCount } from './admin';

describe('admin display helpers', () => {
  it('describes known audit actions and shows others as they are', () => {
    expect(actionText('user.suspend')).toBe('Suspended an account');
    expect(actionText('something.new')).toBe('something.new');
  });

  it('counts pages', () => {
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(25, 25)).toBe(1);
    expect(pageCount(26, 25)).toBe(2);
  });

  it('shows audit values', () => {
    expect(auditValueText(null)).toBe('—');
    expect(auditValueText({ a: 1 })).toBe('{\n  "a": 1\n}');
  });
});
