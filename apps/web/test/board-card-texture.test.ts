import { describe, expect, it } from 'vitest';
import type { CardDto } from '@campfire/shared';
import { drawCard, TEX_H, TEX_W } from '../src/scene/BoardCards';

type Call = { op: string; args: unknown[]; fillStyle: unknown; textAlign: string };

/** A canvas whose 2D context records every draw call with the fill style and alignment in effect. */
function recorder() {
  const calls: Call[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '#000',
    strokeStyle: '#000',
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineWidth: 1,
    imageSmoothingEnabled: true,
    measureText: (t: string) => ({ width: t.length * 10 }),
  };
  for (const op of ['fillRect', 'clearRect', 'strokeRect', 'fillText', 'drawImage', 'beginPath', 'arc', 'fill', 'stroke', 'save', 'restore', 'rect', 'clip'])
    ctx[op] = (...args: unknown[]) => calls.push({ op, args, fillStyle: ctx.fillStyle, textAlign: ctx.textAlign as string });
  const canvas = { width: TEX_W, height: TEX_H, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, calls };
}

const card: CardDto = {
  id: 'c1',
  roomId: 'r1',
  type: 'good',
  text: 'Быстро чинили баги',
  author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
};

const draw = (opts: Partial<Parameters<typeof drawCard>[2]> = {}) => {
  const { canvas, calls } = recorder();
  drawCard(canvas, card, { stackSize: 1, star: 0, mine: false, avatar: null, ...opts });
  return calls;
};
const texts = (calls: Call[]) => calls.filter((c) => c.op === 'fillText');

describe('drawCard', () => {
  it('border is white for mine, dark otherwise', () => {
    const full = (calls: Call[]) => calls.find((c) => c.op === 'fillRect' && c.args[2] === TEX_W && c.args[3] === TEX_H);
    expect(full(draw({ mine: true }))?.fillStyle).toBe('#ffffff');
    expect(full(draw({ mine: false }))?.fillStyle).toBe('#1a1008');
  });

  it('author bottom-left with avatar', () => {
    const avatar = {} as CanvasImageSource;
    const calls = draw({ avatar });
    const name = texts(calls).find((c) => c.args[0] === 'Дима')!;
    expect(name.textAlign).toBe('left');
    expect(name.args[1] as number).toBeGreaterThan(12 + 20);
    expect(name.args[2] as number).toBeGreaterThan(TEX_H * 0.75);
    const img = calls.find((c) => c.op === 'drawImage')!;
    expect(img.args[0]).toBe(avatar);
    expect(img.args[1] as number).toBeLessThan(name.args[1] as number);
    expect(texts(calls).some((c) => String(c.args[0]).startsWith('—'))).toBe(false);
  });

  it('avatar placeholder when the photo is not loaded', () => {
    const calls = draw({ avatar: null });
    expect(calls.some((c) => c.op === 'drawImage')).toBe(false);
    expect(calls.some((c) => c.op === 'fillRect' && c.fillStyle === '#e0a878')).toBe(true);
  });

  it('stack badge bottom-right, vote badge top-right without star', () => {
    const calls = draw({ stackSize: 3, star: 12 });
    const stack = texts(calls).find((c) => c.args[0] === '×3')!;
    const votes = texts(calls).find((c) => c.args[0] === '12')!;
    expect(stack.args[2] as number).toBeGreaterThan(TEX_H / 2);
    expect(stack.args[1] as number).toBeGreaterThan(TEX_W / 2);
    expect(votes.args[2] as number).toBeLessThan(TEX_H / 2);
    expect(texts(calls).some((c) => String(c.args[0]).includes('★'))).toBe(false);
    // the pin head is drawn as a red circle
    expect(calls.some((c) => c.op === 'arc') || calls.some((c) => c.op === 'fillRect' && c.fillStyle === '#c62828')).toBe(true);
  });

  it('a long author name stops before the stack badge', () => {
    const { canvas, calls } = recorder();
    drawCard(canvas, { ...card, author: { ...card.author, name: 'Очень-очень длинное имя автора карточки' } }, { stackSize: 3, star: 0, mine: false, avatar: null });
    const name = texts(calls).find((c) => String(c.args[0]).startsWith('Очень'))!;
    const stack = texts(calls).find((c) => c.args[0] === '×3')!;
    // Cut off with «…», not squeezed: the drawn text fits as measured (10 px per char in the recorder).
    const drawn = String(name.args[0]);
    expect(drawn.endsWith('…')).toBe(true);
    expect(name.args[3]).toBeUndefined();
    // badge text is centred in a box at least as wide as the text + padding
    expect((name.args[1] as number) + drawn.length * 10).toBeLessThan((stack.args[1] as number) - 15);
  });
});
