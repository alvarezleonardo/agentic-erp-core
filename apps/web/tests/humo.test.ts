import { describe, expect, it } from 'vitest';
import { cn } from '../lib/utils';

describe('apps/web', () => {
  it('cn combina clases y resuelve conflictos de Tailwind', () => {
    expect(cn('p-2', 'p-4', false && 'hidden')).toBe('p-4');
  });
});
