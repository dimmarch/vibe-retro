import { describe, expect, it } from 'vitest';
import { pluralRu } from '../src/ui/plural';

const pins = (n: number) => `${n} ${pluralRu(n, 'булавка', 'булавки', 'булавок')}`;

describe('pluralRu', () => {
  it.each([
    [1, '1 булавка'],
    [2, '2 булавки'],
    [5, '5 булавок'],
    [11, '11 булавок'],
    [21, '21 булавка'],
    [22, '22 булавки'],
    [0, '0 булавок'],
    [14, '14 булавок'],
  ])('%i', (n, s) => expect(pins(n)).toBe(s));
});
