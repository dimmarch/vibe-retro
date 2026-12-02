import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Matrix4, MeshBasicMaterial, Texture, Vector3, type Mesh, type Object3D, type PointLight } from 'three';
import { BOARD, CARD_TYPES, SEATS, TABLE, type CardDto } from '@campfire/shared';

// drei's <Stars> builds a ShaderMaterial; keep it out of the headless renderer.
vi.mock('@react-three/drei', () => ({ Stars: () => null }));

import { INTERACTABLE_NAMES, World } from '../src/scene/World';
import { boardTextMaterial } from '../src/scene/Board';
import { BoardCards } from '../src/scene/BoardCards';
import { useRoom } from '../src/state/room';
import { TABLE_TOP_SIZE } from '../src/scene/layout';
import { creatureLayout, decorLayout, LOG_CENTRE_Y, owlSpot, type CreatureSpot } from '../src/scene/layout';
import { makeLogEndTexture } from '../src/scene/textures';
import { FIRE_LIGHT } from '../src/scene/Campfire';
import { FOG_FAR, FOG_NEAR } from '../src/scene/SceneCanvas';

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
    expect(INTERACTABLE_NAMES.pinbox).toBe('pinbox');
    expect(INTERACTABLE_NAMES.seat('L0S1')).toBe('seat:L0S1');
  });
});

describe('World', () => {
  it('tags card stacks, the board and all 10 seats as interactable meshes', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const found = collectInteract(r.scene.instance);

    for (const t of CARD_TYPES) expect(found.get(`table:${t}`)?.type).toBe('Mesh');
    expect(found.get('board')?.type).toBe('Mesh');
    expect(found.get('pinbox')?.type).toBe('Mesh');

    const seats = [...found.keys()].filter((k) => k.startsWith('seat:'));
    expect(seats.sort()).toEqual(SEATS.map((s) => `seat:${s.id}`).sort());
    for (const k of seats) expect(found.get(k)?.type).toBe('Mesh');
    await r.unmount();
  });

  it('places seat hitboxes invisibly on their half of the log, stacks at the table, board at BOARD', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const found = collectInteract(r.scene.instance);
    r.scene.instance.updateMatrixWorld(true);

    for (const s of SEATS) {
      const hit = found.get(`seat:${s.id}`)!;
      const p = hit.getWorldPosition(hit.position.clone());
      // Centre of the seat's half of the log: within 5 cm of the seat, on the log's axis.
      expect(Math.hypot(p.x - s.pos[0], p.z - s.pos[1])).toBeLessThan(0.06);
      expect(p.y).toBeCloseTo(LOG_CENTRE_Y, 3);
      expect(hit.userData.outline).toBeUndefined(); // box outline, like the cards
      expect(hit.visible).toBe(true); // raycastable…
      expect((hit as unknown as { material: { visible: boolean } }).material.visible).toBe(false); // …but not drawn
    }
    for (const t of CARD_TYPES) {
      const stack = found.get(`table:${t}`)!;
      const p = stack.getWorldPosition(stack.position.clone());
      expect(Math.hypot(p.x - TABLE.pos[0], p.z - TABLE.pos[1])).toBeLessThan(1);
    }
    // One card of each colour lies on the table, each at its own angle.
    const table = r.scene.instance.children.find((o) => o.name === 'table')!;
    const cards: Object3D[] = [];
    table.traverse((o) => {
      if (o.name.startsWith('table-card:')) cards.push(o);
    });
    expect(cards.map((c) => c.name).sort()).toEqual(CARD_TYPES.map((t) => `table-card:${t}`).sort());
    expect(new Set(cards.map((c) => c.rotation.y.toFixed(3))).size).toBe(CARD_TYPES.length);
    const board = found.get('board')!;
    const bp = board.getWorldPosition(board.position.clone());
    expect(Math.hypot(bp.x - BOARD.pos[0], bp.z - BOARD.pos[1])).toBeLessThan(0.5);
    await r.unmount();
  });

  it('lays big square cards on the table without overlaps, each covered by its aim hitbox', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const table = r.scene.instance.children.find((o) => o.name === 'table')!;
    const size = new Vector3();
    const cards: Mesh[] = [];
    table.traverse((o) => {
      if (o.name.startsWith('table-card:')) cards.push(o as Mesh);
    });
    const reach = Math.SQRT2 * 0.13; // half-diagonal: the farthest a rotated card reaches from its centre
    for (const c of cards) {
      c.geometry.computeBoundingBox();
      c.geometry.boundingBox!.getSize(size);
      expect(size.x).toBeCloseTo(0.26, 5);
      expect(size.z).toBeCloseTo(0.26, 5);
      expect(size.y).toBeCloseTo(0.02, 5);
      const x = c.parent!.position.x;
      const z = c.parent!.position.z;
      expect(Math.abs(x) + reach).toBeLessThanOrEqual(0.8);
      expect(Math.abs(z) + reach).toBeLessThanOrEqual(0.4);
      const hit = c.parent!.children.find((o) => o.userData.interact) as Mesh;
      hit.geometry.computeBoundingBox();
      hit.geometry.boundingBox!.getSize(size);
      expect(size.x / 2).toBeGreaterThanOrEqual(reach);
      expect(size.z / 2).toBeGreaterThanOrEqual(reach);
    }
    for (let i = 0; i < cards.length; i++)
      for (let j = i + 1; j < cards.length; j++)
        expect(Math.abs(cards[i]!.parent!.position.x - cards[j]!.parent!.position.x)).toBeGreaterThanOrEqual(2 * reach);
    await r.unmount();
  });

  it('renders the five decor props at their layout positions', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const root = r.scene.instance;
    root.updateMatrixWorld(true);
    for (const p of decorLayout()) {
      const g = root.getObjectByName(`decor-${p.kind}`)!;
      expect(g, p.kind).toBeDefined();
      expect(g.position.x).toBeCloseTo(p.x, 5);
      expect(g.position.y).toBe(0);
      expect(g.position.z).toBeCloseTo(p.z, 5);
      expect(g.rotation.y).toBeCloseTo(p.yaw, 5);
      expect(g.children.length).toBeGreaterThan(0);
      const v = new Vector3();
      g.traverse((o) => {
        expect(o.userData.interact).toBeUndefined();
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          // Every piece (pegs and guy ropes included) stays inside the bush ring, nothing sinks.
          expect(Math.hypot(v.x, v.z), p.kind).toBeLessThan(11.5);
          expect(v.y, p.kind).toBeGreaterThan(-0.05);
        }
      });
    }
    await r.unmount();
  });

  it('maps the tent prisms\' UVs to [0,1] per face (pixel noise, no clamped streaks)', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const camp = r.scene.instance.getObjectByName('decor-camp')!;
    const prisms: Mesh[] = [];
    camp.traverse((o) => {
      if ((o as Mesh).isMesh && (o as Mesh).geometry.type === 'ExtrudeGeometry') prisms.push(o as Mesh);
    });
    expect(prisms.length).toBeGreaterThanOrEqual(2); // tent body + doorway
    for (const m of prisms) {
      const uv = m.geometry.getAttribute('uv');
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < uv.count * 2; i++) {
        min = Math.min(min, uv.array[i]!);
        max = Math.max(max, uv.array[i]!);
      }
      expect(min).toBeCloseTo(0, 5);
      expect(max).toBeCloseTo(1, 5);
    }
    await r.unmount();
  });

  it('shows growth rings on the woodpile log ends and the chopping block top', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const ringed: Mesh[] = [];
    r.scene.instance.getObjectByName('decor-woodpile')!.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.some((x) => (x as { map?: unknown }).map === makeLogEndTexture())) ringed.push(m); // ends and stump top
    });
    expect(ringed.length).toBeGreaterThanOrEqual(3); // pile log ends, rolled-off log, chopping block
    await r.unmount();
  });

  it('the kitchen keeps its fire: lantern plus glowing embers', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const glowing: Mesh[] = [];
    r.scene.instance.getObjectByName('decor-kitchen')!.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && (m.material as { type: string }).type === 'MeshBasicMaterial') glowing.push(m);
    });
    expect(glowing.length).toBeGreaterThan(1);
    await r.unmount();
  });

  it('draws cut wood as flat discs only: no thin side band that shows a light rim', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    let checked = 0;
    r.scene.instance.getObjectByName('decor-woodpile')!.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      if ((m.material as { map?: unknown }).map !== makeLogEndTexture()) return;
      const n = m.geometry.getAttribute('normal');
      const idx = m.geometry.getIndex();
      const tri = idx ? idx.count / 3 : n.count / 3;
      const at = (k: number) => (idx ? idx.getX(k) : k);
      for (let t = 0; t < tri; t++) {
        const [a, b, c] = [at(3 * t), at(3 * t + 1), at(3 * t + 2)];
        for (const v of [b, c]) {
          // A flat disc has one normal per face; a cylinder side bends its normals around the rim.
          expect(n.getX(v) * n.getX(a) + n.getY(v) * n.getY(a) + n.getZ(v) * n.getZ(a)).toBeGreaterThan(0.999);
        }
      }
      checked++;
    });
    expect(checked).toBeGreaterThanOrEqual(2); // pile log ends, stump top
    await r.unmount();
  });

  it('merges the canoe hull slices into a few meshes', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    let meshes = 0;
    r.scene.instance.getObjectByName('decor-canoe')!.traverse((o) => {
      if ((o as Mesh).isMesh) meshes++;
    });
    expect(meshes).toBeLessThan(60); // 34 slices × 8 boxes would be 272 alone
    await r.unmount();
  });

  it('renders in idle mode', async () => {
    const r = await ReactThreeTestRenderer.create(<World idle />);
    await r.advanceFrames(3, 0.016);
    expect(collectInteract(r.scene.instance).size).toBe(3 + 1 + 1 + SEATS.length);
    await r.unmount();
  });
});

describe('creatures', () => {
  const named = (root: Object3D, n: string) => {
    const out: Object3D[] = [];
    root.traverse((o) => {
      if (o.name === n) out.push(o);
    });
    return out;
  };

  it('idle: 3 wolves + owl, no human; live: one human too', async () => {
    const a = await ReactThreeTestRenderer.create(<World idle />);
    expect(named(a.scene.instance, 'creature:wolf')).toHaveLength(3);
    expect(named(a.scene.instance, 'creature:owl')).toHaveLength(1);
    expect(named(a.scene.instance, 'creature:human')).toHaveLength(0);
    await a.unmount();
    const b = await ReactThreeTestRenderer.create(<World />);
    expect(named(b.scene.instance, 'creature:human')).toHaveLength(1);
    await b.unmount();
  });

  it('eyes ignore fog; human eyes are red, wolf and owl eyes white', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    for (const kind of ['wolf', 'owl', 'human']) {
      for (const g of named(r.scene.instance, `creature:${kind}`)) {
        const eyes = named(g, 'eye') as Mesh[];
        expect(eyes.length).toBeGreaterThanOrEqual(2);
        for (const e of eyes) {
          const m = e.material as MeshBasicMaterial;
          expect(m.fog).toBe(false);
          if (kind === 'human') {
            expect(m.color.r).toBeGreaterThan(0.8);
            expect(m.color.g).toBeLessThan(0.3);
            expect(m.color.b).toBeLessThan(0.3);
          } else {
            expect(m.color.r).toBeGreaterThan(0.8);
            expect(m.color.g).toBeGreaterThan(0.8);
            expect(m.color.b).toBeGreaterThan(0.8);
          }
        }
      }
    }
    await r.unmount();
  });
});

describe('creature eye placement', () => {
  const named = (root: Object3D, n: string) => {
    const out: Object3D[] = [];
    root.traverse((o) => {
      if (o.name === n) out.push(o);
    });
    return out;
  };
  const eyesOf = (g: Object3D) => {
    g.updateWorldMatrix(true, true);
    return named(g, 'eye').map((e) => ({ p: e.getWorldPosition(new Vector3()), s: e.scale.x }));
  };
  const check = (g: Object3D, spot: CreatureSpot) => {
    const eyes = eyesOf(g);
    expect(eyes).toHaveLength(2);
    for (const e of eyes) {
      expect(e.p.y).toBeCloseTo(spot.eyeY, 6);
      expect(e.s).toBeCloseTo(spot.eyeSize, 9);
    }
    expect(eyes[0]!.p.distanceTo(eyes[1]!.p)).toBeCloseTo(spot.eyeGap, 6);
  };

  it('renders every eye centre at its spot eyeY with the spot gap and size; the owl sits on this load\'s perch', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const c = creatureLayout();
    named(r.scene.instance, 'creature:wolf').forEach((g, i) => check(g, c.wolves[i]!));
    const owl = named(r.scene.instance, 'creature:owl')[0]!;
    expect(owl.position.x).toBeCloseTo(owlSpot().x, 9);
    expect(owl.position.z).toBeCloseTo(owlSpot().z, 9);
    check(owl, owlSpot());
    const human = named(r.scene.instance, 'creature:human')[0]!;
    const hs = c.humanSpots.find((h) => Math.abs(h.x - human.position.x) < 1e-9)!;
    check(human, hs);
    await r.unmount();
  });
});

describe('human eyes', () => {
  it('never blink: eyes stay visible well past the longest blink gap', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const human = r.scene.instance.getObjectByName('creature:human')!;
    const eyes: Object3D[] = [];
    human.traverse((o) => {
      if (o.name === 'eye') eyes.push(o);
    });
    expect(eyes.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 100; i++) {
      await r.advanceFrames(1, 0.1);
      for (const e of eyes) expect(e.visible).toBe(true);
    }
    await r.unmount();
  });
});

describe('night lighting', () => {
  const lights = async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const byType = (t: string) => {
      const out: any[] = [];
      r.scene.instance.traverse((o) => {
        if (o.type === t) out.push(o);
      });
      return out;
    };
    return byType;
  };

  it('keeps the fill light low', async () => {
    const byType = await lights();
    expect(byType('AmbientLight')[0].intensity).toBeCloseTo(0.07);
    expect(byType('HemisphereLight')[0].intensity).toBeCloseTo(0.13);
    expect(byType('DirectionalLight')[0].intensity).toBeCloseTo(0.28);
  });

  it('gives the campfire a short, steep light', async () => {
    const byType = await lights();
    const fire = byType('PointLight').find((l) => l.color.getHexString() === 'ff9440');
    expect(fire.distance).toBe(10);
    expect(fire.decay).toBe(2);
  });

  it('pins fire and fog constants', () => {
    expect(FIRE_LIGHT).toMatchObject({ base: 6, flicker: 1.6, distance: 10, decay: 2 });
    expect([FOG_NEAR, FOG_FAR]).toEqual([5, 24]);
  });
});

describe('board text at night', () => {
  it('keeps board text materials out of the fog, so far seats can still read the cards', () => {
    const m = boardTextMaterial(new Texture(), '#d9d2c4');
    expect(m.fog).toBe(false);
    expect(m.toneMapped).toBe(false);
    expect(m.color.getHexString()).toBe('d9d2c4');
  });

  it('renders the board header without fog', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const board = collectInteract(r.scene.instance).get('board')!.parent!;
    const textured: MeshBasicMaterial[] = [];
    board.traverse((o) => {
      const m = (o as Mesh).material;
      if (m instanceof MeshBasicMaterial && m.map) textured.push(m);
    });
    expect(textured.length).toBeGreaterThan(0);
    for (const m of textured) expect(m.fog).toBe(false);
    await r.unmount();
  });
});

describe('my votes on the 3D board', () => {
  const card = (id: string, minute: number, extra: Partial<CardDto> = {}): CardDto => {
    const at = new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
    return {
      id,
      roomId: 'r1',
      type: 'good',
      text: id,
      author: { id: 'u1', name: 'Дима', avatar: { kind: 'preset', ref: 'p1' } },
      createdAt: at,
      updatedAt: at,
      stackId: null,
      stackPos: null,
      votes: 0,
      votesRev: 0,
      ...extra,
    };
  };

  it('frames only the units that hold my vote (any card of a stack), by the top card id', async () => {
    useRoom.getState().reset();
    useRoom.getState().setCards([
      card('a', 1, { stackId: 's', stackPos: 0, votes: 1 }),
      card('b', 2, { stackId: 's', stackPos: 1, votes: 1 }),
      card('c', 3, { votes: 2 }),
    ]);
    useRoom.setState({ myVotes: { b: 1 } });
    const r = await ReactThreeTestRenderer.create(<BoardCards />);
    const names: string[] = [];
    r.scene.instance.traverse((o) => {
      if (o.name.startsWith('card-mine:')) names.push(o.name);
    });
    expect(names).toEqual(['card-mine:a']);
    const frame = r.scene.instance.getObjectByName('card-mine:a') as Mesh;
    expect(frame.type).toBe('Mesh');

    await ReactThreeTestRenderer.act(async () => useRoom.setState({ myVotes: { c: 1 } }));
    names.length = 0;
    r.scene.instance.traverse((o) => {
      if (o.name.startsWith('card-mine:')) names.push(o.name);
    });
    expect(names).toEqual(['card-mine:c']);
    await r.unmount();
    useRoom.getState().reset();
  });

  it('keeps the frame clear of z-fighting: well behind its top plate, in front of the stack underlays, offset back', async () => {
    useRoom.getState().reset();
    useRoom.getState().setCards([
      card('a', 1, { stackId: 's', stackPos: 0, votes: 1 }),
      card('b', 2, { stackId: 's', stackPos: 1, votes: 1 }),
      card('x', 3, { stackId: 's', stackPos: 2, votes: 0 }),
    ]);
    useRoom.setState({ myVotes: { a: 1 } });
    const r = await ReactThreeTestRenderer.create(<BoardCards />);
    const frame = r.scene.instance.getObjectByName('card-mine:a') as Mesh;
    const unit = frame.parent!;
    const plates = unit.children.filter((o) => o !== frame && (o as Mesh).material !== frame.material && (o as Mesh).material instanceof MeshBasicMaterial && ((o as Mesh).material as MeshBasicMaterial).visible) as Mesh[];
    const zs = plates.map((p) => p.position.z).sort((x, y) => y - x);
    const [top, firstUnderlay] = zs;
    // At least ~5 depth-buffer steps apart at a far seat (near 0.05 m, 24-bit depth, ~8 m away).
    expect(top - frame.position.z).toBeGreaterThanOrEqual(0.0004 - 1e-9);
    expect(frame.position.z - firstUnderlay).toBeGreaterThanOrEqual(0.0004 - 1e-9);
    const mat = frame.material as MeshBasicMaterial;
    expect(mat.polygonOffset).toBe(true);
    expect(mat.polygonOffsetFactor).toBeGreaterThan(0);
    expect(mat.polygonOffsetUnits).toBeGreaterThan(0);
    await r.unmount();
    useRoom.getState().reset();
  });

  it('keeps the big pin box on the table, clear of the stacks, with a warm lantern light beside it', async () => {
    const r = await ReactThreeTestRenderer.create(<World />);
    const found = collectInteract(r.scene.instance);
    r.scene.instance.updateMatrixWorld(true);
    const hit = found.get('pinbox') as Mesh;
    // Everything in the table group's local frame (x across the top, z across its depth).
    const tableGroup = hit.parent!.parent!;
    const toTable = new Matrix4().copy(tableGroup.matrixWorld).invert();
    const localBox = (m: Mesh) => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox!.clone().applyMatrix4(new Matrix4().multiplyMatrices(toTable, m.matrixWorld));
    };
    const box = localBox(hit);
    expect(box.min.x).toBeGreaterThanOrEqual(-TABLE_TOP_SIZE.w / 2);
    expect(box.max.x).toBeLessThanOrEqual(TABLE_TOP_SIZE.w / 2);
    expect(box.min.z).toBeGreaterThanOrEqual(-TABLE_TOP_SIZE.d / 2);
    expect(box.max.z).toBeLessThanOrEqual(TABLE_TOP_SIZE.d / 2);
    expect(box.max.x - box.min.x).toBeGreaterThanOrEqual(0.45);
    // No overlap with any card-stack hitbox.
    for (const t of CARD_TYPES) expect(box.intersectsBox(localBox(found.get(`table:${t}`) as Mesh))).toBe(false);
    const lights: Object3D[] = [];
    r.scene.instance.traverse((o) => {
      if (o.type === 'PointLight' && (o as PointLight).color.getHexString() === 'ffc27a') lights.push(o);
    });
    const bc = box.getCenter(new Vector3());
    const near = lights
      .map((l) => l.getWorldPosition(new Vector3()).applyMatrix4(toTable))
      .filter((lp) => Math.hypot(lp.x - bc.x, lp.z - bc.z) < 0.5);
    expect(near).toHaveLength(1);
    expect(Math.abs(near[0]!.x)).toBeLessThan(Math.abs(bc.x));
    await r.unmount();
  });
});
