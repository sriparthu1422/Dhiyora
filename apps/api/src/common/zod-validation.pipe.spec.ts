import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.object({ name: z.string().min(1) }));

  it('returns the parsed value when valid', () => {
    expect(pipe.transform({ name: 'Dhiyora', extra: 1 })).toEqual({ name: 'Dhiyora' });
  });

  it('throws 400 with the failing field when invalid', () => {
    expect(() => pipe.transform({ name: '' })).toThrow(BadRequestException);
    expect(() => pipe.transform({})).toThrow(/name/);
  });
});
