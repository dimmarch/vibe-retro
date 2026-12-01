import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Object3D } from 'three';
import { BOARD, CARD_TYPES, SEATS, TABLE } from '@campfire/shared';

// drei's <Stars> builds a ShaderMaterial; keep it out of the headless renderer.
vi.mock('@react-three/drei', () => ({ Stars: () => null }));

import { INTERACTABLE_NAMES, World } from '../src/scene/World';

function collectInteract(root: Object3D): Map<string, Object3D> {
  const found = new Map<string, Object3D>();
  root.traverse((o) => {
    const tag = o.userData.interact as string | undefined;
    if (tag) found.set(tag, o);
  });
  return found;
}

describe('INTERACTABLE_NAMES', () => {
  it('builds the interaction tags', () => {
    expect(INTERACTABLE_NAMES.table('good')).toBe('table:good');
    expect(INTERACTABLE_NAMES.board).toBe('board');
    expect(INTERACTABLE_NAMES.seat('L0S1')).toBe('seat:L0S1');
  });
});

describe('World', () => {
  it('tags card stacks, the board and all 10 seats as interactable meshes', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const found = collectInteract(r.scene.instance);

    for (const t of CARD_TYPES) expect(found.get(`table:${t}`)?.type).toBe('Mesh');
    expect(found.get('board')?.type).toBe('Mesh');

    const seats = [...found.keys()].filter((k) => k.startsWith('seat:'));
    expect(seats.sort()).toEqual(SEATS.map((s) => `seat:${s.id}`).sort());
    for (const k of seats) expect(found.get(k)?.type).toBe('Mesh');
    await r.unmount();
  });

  it('places seat hitboxes invisibly above their seats, stacks at the table, board at BOARD', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const found = collectInteract(r.scene.instance);
    r.scene.instance.updateMatrixWorld(true);

    for (const s of SEATS) {
      const hit = found.get(`seat:${s.id}`)!;
      const p = hit.getWorldPosition(hit.position.clone());
      expect(p.x).toBeCloseTo(s.pos[0], 3);
      expect(p.z).toBeCloseTo(s.pos[1], 3);
      expect(p.y).toBeGreaterThan(0.3);
      expect(hit.visible).toBe(true); // raycastable…
      expect((hit as unknown as { material: { visible: boolean } }).material.visible).toBe(false); // …but not drawn
    }
    for (const t of CARD_TYPES) {
      const stack = found.get(`table:${t}`)!;
      const p = stack.getWorldPosition(stack.position.clone());
      expect(Math.hypot(p.x - TABLE.pos[0], p.z - TABLE.pos[1])).toBeLessThan(1);
    }
    const board = found.get('board')!;
    const bp = board.getWorldPosition(board.position.clone());
    expect(Math.hypot(bp.x - BOARD.pos[0], bp.z - BOARD.pos[1])).toBeLessThan(0.5);
    await r.unmount();
  });

  it('renders in idle mode', async () => {
    const r = await ReactThreeTestRenderer.create(<World idle />);
    await r.advanceFrames(3, 0.016);
    expect(collectInteract(r.scene.instance).size).toBe(3 + 1 + SEATS.length);
    await r.unmount();
  });
});
