import type { ReactNode } from 'react';
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type UVGenerator,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHAIR_SEAT_ID, KITCHEN_CHAIR, KITCHEN_FIRE } from '@campfire/shared';
import { CAMP_PACKS, decorLayout, type DecorKind } from './layout';
import { makeLogEndTexture, makePixelTexture, type PixelKind } from './textures';

/*
 * Clearing props, ported from docs/superpowers/specs/assets/2026-12-01-camp-decor-mockup.html
 * (clothesline: …-mockup-v1.html). Each prop is built in its local frame (see DECOR_DEFS in
 * ./layout): origin on the ground, local +z towards the fire, local x along the tangent.
 */

type V3 = [number, number, number];
type Rot = [number, number, number] | [number, number, number, 'XYZ' | 'YXZ'];

// ---- shared geometry & materials -------------------------------------------------------------
const boxes = new Map<string, BoxGeometry>();
const boxGeo = (w: number, h: number, d: number) => {
  const k = `${w}|${h}|${d}`;
  let g = boxes.get(k);
  if (!g) boxes.set(k, (g = new BoxGeometry(w, h, d)));
  return g;
};
const cylinders = new Map<string, CylinderGeometry>();
const cylGeo = (r: number, h: number, seg: number) => {
  const k = `${r}|${h}|${seg}`;
  let g = cylinders.get(k);
  if (!g) cylinders.set(k, (g = new CylinderGeometry(r, r, h, seg)));
  return g;
};
const discs = new Map<string, CircleGeometry>();
/** Flat cut face (faces +z): no side band, so the rings texture never smears into a light rim. */
const discGeo = (r: number, seg: number) => {
  const k = `${r}|${seg}`;
  let g = discs.get(k);
  if (!g) discs.set(k, (g = new CircleGeometry(r, seg)));
  return g;
};
const prisms = new Map<string, ExtrudeGeometry>();
/**
 * UVs in [0,1] per face, like a box: the pixel textures clamp to edge, so ExtrudeGeometry's default
 * metre-based UVs would smear the edge texels. Caps span the shape's bounding box, each side wall
 * spans its edge (u) and the depth (v).
 */
function unitUV(pts: [number, number][]): UVGenerator {
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  const at = (v: number[], i: number) => new Vector2((v[i * 3]! - x0) / w, (v[i * 3 + 1]! - y0) / h);
  return {
    generateTopUV: (_g, v, a, b, c) => [at(v, a), at(v, b), at(v, c)],
    generateSideWallUV: () => [new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1)],
  };
}
/** Extruded 2D outline (x, y) along z, centred on z = 0. */
const prismGeo = (pts: [number, number][], depth: number) => {
  const k = `${JSON.stringify(pts)}|${depth}`;
  let g = prisms.get(k);
  if (!g) {
    g = new ExtrudeGeometry(new Shape(pts.map(([a, b]) => new Vector2(a, b))), {
      depth,
      bevelEnabled: false,
      UVGenerator: unitUV(pts),
    });
    g.translate(0, 0, -depth / 2);
    prisms.set(k, g);
  }
  return g;
};

/** A static piece baked into a merged mesh: geometry, material and its transform in the prop frame. */
type Part = { g: BufferGeometry; m: Material; at: Matrix4 };
type Merged = { geometry: BufferGeometry; material: Material }[];
const ONE = new Vector3(1, 1, 1);
const xform = (p: V3, r: Rot = [0, 0, 0], parent?: Matrix4) => {
  const local = new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(r[0], r[1], r[2], r[3])), ONE);
  return parent ? parent.clone().multiply(local) : local;
};
/** One geometry per material, with every part's transform baked in. */
function merge(parts: Part[]): Merged {
  const byMat = new Map<Material, BufferGeometry[]>();
  for (const { g, m, at } of parts) {
    const list = byMat.get(m) ?? [];
    list.push(g.clone().applyMatrix4(at));
    byMat.set(m, list);
  }
  return [...byMat].map(([material, geos]) => ({ geometry: mergeGeometries(geos)!, material }));
}
function MergedMeshes({ parts }: { parts: Merged }) {
  return (
    <>
      {parts.map(({ geometry, material }, i) => (
        <mesh key={i} geometry={geometry} material={material} />
      ))}
    </>
  );
}
const lazy = <T,>(build: () => T) => {
  let v: T | undefined;
  return () => (v ??= build());
};

const mats = new Map<string, Material>();
function mat(hex: string, kind: PixelKind = 'cloth'): Material {
  const k = `${kind}|${hex}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new MeshLambertMaterial({ map: makePixelTexture(kind, hex, 41) })));
  return m;
}
function glow(hex: string): Material {
  const k = `glow|${hex}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new MeshBasicMaterial({ color: hex, toneMapped: false })));
  return m;
}

/** Cut wood (log ends, stump top): growth rings, shared with the seat logs. */
const rings = lazy(() => new MeshLambertMaterial({ map: makeLogEndTexture() }));
/** Same rings for an upward-facing cut (stump top): warmed up, since the bluish sky light washes a level cut out to grey. */
const ringsUp = lazy(() => new MeshLambertMaterial({ map: makeLogEndTexture(), color: '#ffc890' }));

function B({ s, p, m, r }: { s: V3; p: V3; m: Material; r?: Rot }) {
  return <mesh geometry={boxGeo(...s)} material={m} position={p} rotation={r} />;
}
/** `m` may be [side, top cap, bottom cap] (CylinderGeometry groups). */
function Cy({ radius, h, p, m, r, seg = 8 }: { radius: number; h: number; p: V3; m: Material | Material[]; r?: Rot; seg?: number }) {
  return <mesh geometry={cylGeo(radius, h, seg)} material={m} position={p} rotation={r} />;
}
const UP = new Vector3(0, 1, 0);
/** Square-section stick from `a` to `b`. */
function Stick({ a, b, t, m }: { a: V3; b: V3; t: number; m: Material }) {
  const A = new Vector3(...a);
  const d = new Vector3(...b).sub(A);
  const len = d.length();
  const mid = A.addScaledVector(d, 0.5);
  const q = new Quaternion().setFromUnitVectors(UP, d.normalize());
  return <mesh geometry={boxGeo(t, len, t)} material={m} position={mid} quaternion={q} />;
}
function Prism({ pts, depth, p, m }: { pts: [number, number][]; depth: number; p: V3; m: Material }) {
  return <mesh geometry={prismGeo(pts, depth)} material={m} position={p} />;
}

const ROPE = '#d8d0b8';
const PEG = '#b8bcc4';
const WOOD_DARK = '#5a3a22';

// ---- camp: tent + packs ----------------------------------------------------------------------
function Tent() {
  const W = 1.9;
  const L = 2.3;
  const T = 1.35;
  const hw = W / 2;
  const pole = mat('#6b4426', 'bark');
  const rope = mat(ROPE);
  const peg = mat(PEG, 'stone');
  return (
    <>
      <Prism pts={[[-hw, 0], [hw, 0], [0, T]]} depth={L} p={[0, 0, 0]} m={mat('#e8832a')} />
      {/* ridge and darker bottom seams */}
      <Stick a={[0, T + 0.03, -L / 2 - 0.12]} b={[0, T + 0.03, L / 2 + 0.12]} t={0.07} m={pole} />
      {[-1, 1].map((s) => (
        <Stick key={s} a={[s * hw, 0.03, -L / 2]} b={[s * hw, 0.03, L / 2]} t={0.06} m={mat('#b0601f')} />
      ))}
      {/* dark doorway triangle, no flap */}
      <Prism pts={[[-0.5, 0], [0.5, 0], [0, 0.95]]} depth={0.02} p={[0, 0, L / 2 + 0.011]} m={mat('#1c1410')} />
      {[-1, 1].map((s) => {
        const z = s * (L / 2 + 0.06);
        // The back peg is closer: it must stay inside the bush ring (11.5 m).
        const pz = s * (L / 2 + (s > 0 ? 0.85 : 0.55));
        return (
          <group key={s}>
            <Stick a={[0, 0, z]} b={[0, T + 0.06, z]} t={0.05} m={pole} />
            <Stick a={[0, T + 0.02, z]} b={[0, 0.07, pz]} t={0.015} m={rope} />
            <B s={[0.05, 0.14, 0.05]} p={[0, 0.05, pz]} m={peg} />
            {[-1, 1].map((sx) => (
              <B key={sx} s={[0.05, 0.1, 0.05]} p={[sx * (hw + 0.12), 0.04, s * (L / 2 - 0.15)]} m={peg} />
            ))}
          </group>
        );
      })}
      {/* sleeping mat at the door */}
      <B s={[0.8, 0.03, 0.9]} p={[0, 0.015, L / 2 + 0.55]} m={mat('#3d6fd1')} />
      <B s={[0.8, 0.032, 0.08]} p={[0, 0.016, L / 2 + 0.9]} m={mat('#2a4f99')} />
    </>
  );
}

function Backpack({ p, r, col }: { p: V3; r: Rot; col: string }) {
  const c = mat(col);
  const dark = mat('#2f2f2f');
  return (
    <group position={p} rotation={r}>
      <B s={[0.48, 0.7, 0.3]} p={[0, 0.35, 0]} m={c} />
      <B s={[0.5, 0.16, 0.32]} p={[0, 0.78, 0]} m={c} />
      <B s={[0.34, 0.28, 0.1]} p={[0, 0.3, 0.2]} m={dark} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <B s={[0.08, 0.26, 0.2]} p={[s * 0.28, 0.2, 0]} m={dark} />
          <B s={[0.06, 0.55, 0.04]} p={[s * 0.14, 0.42, -0.17]} m={mat('#222222')} />
        </group>
      ))}
      <Cy radius={0.1} h={0.56} p={[0, 0.96, 0]} r={[0, 0, Math.PI / 2]} m={mat('#5f6e3a')} />
    </group>
  );
}

function Packs() {
  const roll: Rot = [0, 0.25, Math.PI / 2];
  return (
    <>
      {/* the red pack toppled over onto its back, top pointing away from the tent */}
      <Backpack p={[-0.4, 0.19, 0]} r={[-Math.PI / 2, 1.3, 0.12, 'YXZ']} col="#c8442f" />
      <Backpack p={[0.15, 0, 0.02]} r={[0, -0.12, 0]} col="#2f6f6a" />
      {/* bedroll */}
      <Cy radius={0.15} h={0.7} p={[0, 0.15, 0.62]} r={roll} m={mat('#6b4a8a')} seg={10} />
      {[-0.2, 0.2].map((dx) => (
        <Cy
          key={dx}
          radius={0.16}
          h={0.03}
          p={[dx * Math.cos(0.25), 0.15, 0.62 - dx * Math.sin(0.25)]}
          r={roll}
          m={mat('#4f3a6a')}
          seg={10}
        />
      ))}
      {/* small pack lying flat */}
      <group position={[-0.85, 0, 0.45]} rotation-y={0.6}>
        <B s={[0.38, 0.16, 0.5]} p={[0, 0.08, 0]} m={mat('#e8832a')} />
        <B s={[0.28, 0.05, 0.22]} p={[0, 0.18, 0.08]} m={mat('#b0601f')} />
      </group>
    </>
  );
}

function Camp() {
  return (
    <>
      <Tent />
      <group position={[CAMP_PACKS.x, 0, CAMP_PACKS.z]} rotation-y={CAMP_PACKS.yaw}>
        <Packs />
      </group>
    </>
  );
}

// ---- woodpile --------------------------------------------------------------------------------
const PILE_LEFT = -0.82;
/** Uneven pile: rows of 5/4/4/2/1 get shorter and slide towards the left stake. */
const PILE_LOGS = (() => {
  let seed = 11;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const step = 0.29;
  const rowH = 0.25;
  const logs: { p: V3; ry: number; tilt: number; R: number; len: number; col: string }[] = [];
  [5, 4, 4, 2, 1].forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const R = 0.12 + r() * 0.04;
      const len = 0.75 + r() * 0.3;
      const x = PILE_LEFT + 0.16 + row * 0.07 + i * step + (r() - 0.5) * 0.05;
      const y = 0.14 + row * rowH + (r() - 0.5) * 0.03;
      const z = (r() - 0.5) * 0.12;
      const ry = (r() - 0.5) * 0.18;
      const col = ['#7a5030', '#8a5a3a', '#6e4a2c', '#94643f'][Math.floor(r() * 4)]!;
      logs.push({ p: [x, y, z], ry, tilt: row * 0.04, R, len, col });
    }
  });
  return logs;
})();
const ALONG_Z: Rot = [Math.PI / 2, 0, 0];
const pileLogs = lazy(() =>
  merge(
    PILE_LOGS.flatMap((l) => {
      const at = xform(l.p, [0, l.ry, l.tilt]);
      // Inside the log's octagon (edge midpoints at R·cos 22.5° ≈ 0.92 R), just off its end caps.
      const grain = discGeo(l.R * 0.9, 8);
      return [
        { g: cylGeo(l.R, l.len, 8), m: mat(l.col, 'bark'), at: xform([0, 0, 0], ALONG_Z, at) },
        ...[-1, 1].map((s) => ({ g: grain, m: rings(), at: xform([0, 0, s * (l.len / 2 + 0.002)], [0, s > 0 ? 0 : Math.PI, 0], at) })),
      ];
    }),
  ),
);

function Woodpile() {
  const stake = mat(WOOD_DARK, 'bark');
  const bx = 1.45;
  const bz = 0.7;
  const top = 0.5;
  return (
    <>
      <MergedMeshes parts={pileLogs()} />
      {/* F target: the whole stack (not the chopping block with the axe) */}
      <mesh geometry={boxGeo(1.62, 1.3, 1.1)} material={itemHitbox} position={[-0.09, 0.65, 0]} userData={{ interact: 'woodpile' }} />
      {/* left stake pushed outwards by the pile */}
      <Stick a={[PILE_LEFT, 0, 0]} b={[PILE_LEFT - 0.06, 1.15, 0]} t={0.08} m={stake} />
      <Stick a={[0.78, 0, 0]} b={[0.8, 0.85, 0]} t={0.07} m={stake} />
      {/* a log that rolled off to the right */}
      <group position={[0.95, 0.13, 0.35]} rotation-y={0.9}>
        <Cy radius={0.13} h={0.8} p={[0, 0, 0]} r={ALONG_Z} m={[mat('#8a5a3a', 'bark'), rings(), rings()]} />
      </group>
      {/* chopping block with a big axe driven into it */}
      <Cy radius={0.32} h={top} p={[bx, top / 2, bz]} m={mat('#7a5030', 'bark')} seg={10} />
      <mesh geometry={discGeo(0.3, 12)} material={ringsUp()} position={[bx, top + 0.002, bz]} rotation-x={-Math.PI / 2} />
      <group position={[bx - 0.08, top + 0.155, bz]} rotation={[0, 0.5, 0.32]}>
        <B s={[0.11, 0.1, 0.08]} p={[0, 0, 0]} m={mat('#4a4f58', 'stone')} />
        <B s={[0.08, 0.06, 0.07]} p={[0, 0.07, 0]} m={mat('#3e434c', 'stone')} />
        <B s={[0.22, 0.26, 0.05]} p={[0, -0.16, 0]} m={mat('#7d8796', 'stone')} />
        <B s={[0.035, 0.26, 0.056]} p={[-0.095, -0.16, 0]} m={mat('#e6ecf2', 'stone')} />
        <Stick a={[0.04, 0, 0]} b={[0.9, 0.04, 0]} t={0.06} m={mat('#b0804a', 'planks')} />
        <B s={[0.09, 0.09, 0.09]} p={[0.92, 0.04, 0]} m={mat('#7a5030', 'bark')} />
      </group>
      {/* split line on the block's top */}
      <B s={[0.36, 0.006, 0.025]} p={[bx - 0.08, top + 0.012, bz]} r={[0, 0.5, 0]} m={mat('#3a2414')} />
      {/* wood chips */}
      {Array.from({ length: 7 }, (_, i) => (
        <B
          key={i}
          s={[0.22, 0.05, 0.08]}
          p={[1.2 + Math.sin(i * 2.1) * 0.4, 0.025, 1.2 + Math.cos(i * 1.7) * 0.2]}
          r={[0, i * 0.9, 0]}
          m={mat('#c89a60', 'planks')}
        />
      ))}
    </>
  );
}

// ---- beer crate ------------------------------------------------------------------------------
const CRATE = { w: 0.42, d: 0.3, h: 0.19, t: 0.02 };
function Bottle({ p, open = false }: { p: V3; open?: boolean }) {
  const glass = mat('#5a3412');
  return (
    <group position={p}>
      <Cy radius={0.056} h={0.21} p={[0, 0.105, 0]} m={glass} />
      <Cy radius={0.058} h={0.085} p={[0, 0.11, 0]} m={mat('#e8d9a8')} />
      <Cy radius={0.042} h={0.035} p={[0, 0.2275, 0]} m={glass} />
      <Cy radius={0.022} h={0.09} p={[0, 0.29, 0]} m={glass} />
      {!open && <Cy radius={0.026} h={0.014} p={[0, 0.342, 0]} m={mat('#d9a82e', 'stone')} />}
    </group>
  );
}
function BeerCrate({ p, yaw }: { p: V3; yaw: number }) {
  const { w, d, h, t } = CRATE;
  const wood = mat('#9a6a3a', 'planks');
  const dark = mat('#3a2414');
  return (
    <group position={p} rotation-y={yaw}>
      <B s={[w - 2 * t, t, d - 2 * t]} p={[0, t / 2, 0]} m={mat('#7a5230', 'planks')} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <B s={[w, h, t]} p={[0, h / 2, s * (d / 2 - t / 2)]} m={wood} />
          <B s={[t, h, d - 2 * t]} p={[s * (w / 2 - t / 2), h / 2, 0]} m={wood} />
          {/* plank seam on the long sides, handle slot on the short ones */}
          <B s={[w + 0.002, 0.006, t + 0.002]} p={[0, h / 2, s * (d / 2 - t / 2)]} m={dark} />
          <B s={[t + 0.004, 0.025, 0.1]} p={[s * (w / 2 - t / 2), h - 0.03, 0]} m={dark} />
        </group>
      ))}
      {[-1, 0, 1].flatMap((i) =>
        [-1, 1].map((j) =>
          i === 1 && j === 1 ? null : (
            <Bottle key={`${i}${j}`} p={[i * 0.12, t, j * 0.06]} open={i === -1 && j === -1} />
          ),
        ),
      )}
      <mesh geometry={boxGeo(w, 0.36, d)} material={itemHitbox} position={[0, 0.18, 0]} userData={{ interact: 'crate' }} />
      {/* the taken bottle stands by the crate, its cap on the ground */}
      <Bottle p={[w / 2 + 0.1, 0, 0.12]} open />
      <Cy radius={0.026} h={0.006} p={[w / 2 + 0.2, 0.003, 0.26]} m={mat('#d9a82e', 'stone')} />
    </group>
  );
}

// ---- kitchen ---------------------------------------------------------------------------------
/** Invisible raycast target for F on the chair (same trick as World's log seat hitboxes). */
const chairHitbox = new MeshBasicMaterial({ visible: false });
const itemHitbox = chairHitbox;

function Kitchen() {
  const cx = -1.05;
  const white = mat('#f0f0f0');
  const black = mat('#2a2a2a', 'stone');
  const frame = mat('#8a8f98', 'stone');
  const canvas = mat('#2f6f6a');
  const chain = mat('#555555', 'stone');
  const SY = 0.46;
  const F = 0.22;
  const BK = -0.2;
  const fx = KITCHEN_FIRE[0];
  const fz = KITCHEN_FIRE[1];
  const apex: V3 = [fx, 1.05, fz];
  return (
    <>
      {/* cooler with a lantern on top */}
      <B s={[0.7, 0.4, 0.42]} p={[cx, 0.2, 0]} m={mat('#3d6fd1')} />
      <B s={[0.72, 0.08, 0.44]} p={[cx, 0.44, 0]} m={white} />
      {[-1, 1].map((s) => (
        <B key={s} s={[0.04, 0.06, 0.2]} p={[cx + s * 0.37, 0.32, 0]} m={white} />
      ))}
      <B s={[0.12, 0.04, 0.12]} p={[cx + 0.18, 0.5, 0]} m={black} />
      <B s={[0.09, 0.14, 0.09]} p={[cx + 0.18, 0.59, 0]} m={glow('#ffd36a')} />
      <B s={[0.12, 0.04, 0.12]} p={[cx + 0.18, 0.68, 0]} m={black} />
      <Stick a={[cx + 0.13, 0.7, 0]} b={[cx + 0.23, 0.7, 0]} t={0.015} m={black} />
      {/* open beer crate in front of the cooler, turned a bit; one bottle taken out and standing next to it */}
      <BeerCrate p={[cx, 0, 0.95]} yaw={0.35} />
      {/* folding chair: X legs, armrests, canvas seat and back */}
      <group position={[KITCHEN_CHAIR.x, 0, KITCHEN_CHAIR.z]} rotation-y={KITCHEN_CHAIR.yaw}>
        {[-1, 1].map((s) => {
          const x = s * 0.24;
          return (
            <group key={s}>
              <Stick a={[x, 0, F]} b={[x, SY, BK]} t={0.03} m={frame} />
              <Stick a={[x, 0, BK]} b={[x, SY, F]} t={0.03} m={frame} />
              <Stick a={[x, SY, BK]} b={[x, 0.95, BK - 0.1]} t={0.03} m={frame} />
              <Stick a={[x, SY + 0.2, F - 0.02]} b={[x, SY + 0.2, BK - 0.03]} t={0.03} m={frame} />
            </group>
          );
        })}
        <B s={[0.48, 0.03, F - BK]} p={[0, SY, (F + BK) / 2]} m={canvas} />
        <B s={[0.48, 0.34, 0.025]} p={[0, 0.76, BK - 0.065]} r={[-0.2, 0, 0]} m={canvas} />
        <mesh
          geometry={boxGeo(0.5, 0.5, 0.45)}
          material={chairHitbox}
          position={[0, SY, 0]}
          userData={{ interact: `seat:${CHAIR_SEAT_ID}` }}
        />
      </group>
      {/* stone ring with embers */}
      {Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2;
        return (
          <B
            key={i}
            s={[0.13, 0.09, 0.11]}
            p={[fx + Math.sin(a) * 0.3, 0.045, fz + Math.cos(a) * 0.3]}
            r={[0, a, 0]}
            m={mat('#6f7076', 'stone')}
          />
        );
      })}
      {Array.from({ length: 7 }, (_, i) => (
        <B
          key={i}
          s={[0.12, 0.04, 0.06]}
          p={[fx + Math.sin(i * 2.4) * 0.12, 0.03, fz + Math.cos(i * 1.9) * 0.12]}
          r={[0, i, 0]}
          m={i % 2 ? glow('#e0581a') : mat('#2a201c', 'stone')}
        />
      ))}
      {/* tripod with a pot hanging on a chain */}
      {[0, 1, 2].map((i) => {
        const a = i * 2.094 + 0.3;
        return (
          <Stick
            key={i}
            a={[fx + Math.sin(a) * 0.48, 0, fz + Math.cos(a) * 0.48]}
            b={[apex[0] + Math.sin(a) * 0.04, apex[1] + 0.08, apex[2] + Math.cos(a) * 0.04]}
            t={0.04}
            m={mat(WOOD_DARK, 'bark')}
          />
        );
      })}
      <Stick a={apex} b={[fx, 0.58, fz]} t={0.012} m={chain} />
      <Cy radius={0.14} h={0.18} p={[fx, 0.42, fz]} m={mat('#2f2f2f', 'stone')} seg={12} />
      <Cy radius={0.145} h={0.02} p={[fx, 0.52, fz]} m={mat('#4a4a4a', 'stone')} seg={12} />
      <Stick a={[fx - 0.14, 0.52, fz]} b={[fx, 0.6, fz]} t={0.012} m={chain} />
      <Stick a={[fx + 0.14, 0.52, fz]} b={[fx, 0.6, fz]} t={0.012} m={chain} />
    </>
  );
}

// ---- canoe -----------------------------------------------------------------------------------
const HULL = { L: 3.8, N: 34, rest: 0.58 };
/** Closed upturned hull: per cross-section a keel plate and two flared sides; sheer rises at the ends. */
const HULL_SLICES = Array.from({ length: HULL.N }, (_, i) => {
  const t = (i + 0.5) / HULL.N - 0.5;
  const k = Math.cos(t * Math.PI * 0.98);
  const w = 0.82 * Math.pow(Math.max(k, 0.02), 0.85);
  const h = 0.3 + 0.18 * (2 * t) ** 4;
  const rim = HULL.rest - 0.18 * (2 * t) ** 4;
  return { x: t * HULL.L, w, h, rim, keelY: rim + h, wb: w * 0.5, wt: w * 0.32 };
});

const hullMeshes = lazy(() => {
  const dx = HULL.L / HULL.N + 0.005;
  const hull = mat('#c8442f');
  const parts: Part[] = [];
  const box = (s: V3, p: V3, m: Material, r?: Rot) => parts.push({ g: boxGeo(...s), m, at: xform(p, r) });
  for (const { x, h, rim, keelY, wb, wt } of HULL_SLICES) {
    box([dx, 0.05, Math.max(2 * wt + 0.06, 0.06)], [x, keelY, 0], hull);
    for (const s of [-1, 1]) {
      const len = Math.hypot(h, wb - wt);
      const th = Math.atan2(s * (wt - wb), h);
      const f = Math.min(0.14 / h, 0.5);
      const zs = s * (wb - (wb - wt) * f + 0.03);
      box([dx, len + 0.04, 0.045], [x, rim + h / 2, (s * (wb + wt)) / 2], hull, [th, 0, 0]);
      box([dx, 0.045, 0.02], [x, rim + h * f, zs], mat('#efe8d6'), [th, 0, 0]); // white stripe
      box([dx, 0.05, 0.07], [x, rim, s * (wb + 0.02)], mat('#8a5a34', 'planks')); // gunwale
    }
    box([dx, 0.03, 0.06], [x, keelY + 0.035, 0], mat('#8a3020')); // keel strip
  }
  return merge(parts);
});

function Paddle({ len, p, r }: { len: number; p: V3; r: Rot }) {
  const wood = mat('#a87a48', 'planks');
  return (
    <group position={p} rotation={r}>
      <B s={[0.17, 0.44, 0.025]} p={[0, 0.22, 0]} m={wood} />
      <B s={[0.17, 0.05, 0.03]} p={[0, 0.025, 0]} m={mat('#c8442f')} />
      <Stick a={[0, 0.43, 0]} b={[0, len - 0.03, 0]} t={0.035} m={wood} />
      <B s={[0.13, 0.045, 0.045]} p={[0, len - 0.02, 0]} m={mat(WOOD_DARK, 'planks')} />
    </group>
  );
}

function Canoe() {
  const { L, rest } = HULL;
  const gunwale = mat('#8a5a34', 'planks');
  const keel = mat('#8a3020');
  const lean = 0.27;
  const Lp = 1.35;
  const footZ = 0.5 + 0.6 * Math.tan(lean);
  return (
    <>
      {/* two sawhorses */}
      {[-0.85, 0.85].map((x) => (
        <group key={x}>
          <B s={[0.08, 0.06, 0.9]} p={[x, 0.55, 0]} m={mat('#a87a48', 'planks')} />
          {[-0.38, 0.38].flatMap((sz) =>
            [-1, 1].map((sx) => (
              <Stick key={`${sz}${sx}`} a={[x + sx * 0.18, 0, sz]} b={[x, 0.53, sz]} t={0.05} m={mat('#8a5a3a', 'planks')} />
            )),
          )}
        </group>
      ))}
      <MergedMeshes parts={hullMeshes()} />
      {[-1, 1].map((s) => (
        <group key={s}>
          {/* stems, deck plates and painted marks */}
          <Stick a={[s * (L / 2 - 0.02), rest - 0.18, 0]} b={[s * (L / 2 - 0.1), rest + 0.32, 0]} t={0.06} m={keel} />
          <B s={[0.3, 0.04, 0.16]} p={[s * (L / 2 - 0.25), rest + 0.12, 0]} m={gunwale} />
          <B s={[0.16, 0.1, 0.02]} p={[s * 1.2, rest + 0.25, 0.36]} r={[-0.32, 0, 0]} m={mat('#e6c235')} />
        </group>
      ))}
      {/* paddle 1 leans ~15° on the gunwale, blade in the grass; paddle 2 lies flat, diagonally */}
      <Paddle len={Lp} p={[-0.3, 0, footZ]} r={[-lean, 0, 0.06]} />
      <Paddle len={Lp} p={[0.35, 0.015, 1.25]} r={[-Math.PI / 2, 1.9, 0, 'YXZ']} />
      {/* life vest */}
      <group position={[1.25, 0.04, 1.15]} rotation-y={-0.5}>
        <B s={[0.46, 0.08, 0.52]} p={[0, 0, 0]} m={mat('#e8832a')} />
        <B s={[0.08, 0.085, 0.52]} p={[0, 0.003, 0]} m={mat('#2a2a2a')} />
        {[-1, 1].map((s) => (
          <B key={s} s={[0.14, 0.09, 0.12]} p={[s * 0.14, 0.005, -0.27]} m={mat('#e8832a')} />
        ))}
      </group>
    </>
  );
}

// ---- clothesline -----------------------------------------------------------------------------
const LINE_X = 1.3;
/** Rope height at x: sags 15 cm in the middle. */
const ropeY = (x: number) => 1.5 - Math.sin(((x + LINE_X) / (2 * LINE_X)) * Math.PI) * 0.15;

function Clothesline() {
  const rope = mat('#e8e2d0');
  const pin = mat('#a87a48', 'planks');
  const sock = mat('#e6c235');
  const xs = Array.from({ length: 21 }, (_, i) => -LINE_X + (2 * LINE_X * i) / 20);
  return (
    <>
      {[-LINE_X, LINE_X].map((x) => (
        <Cy key={x} radius={0.05} h={1.6} p={[x, 0.8, 0]} m={mat(WOOD_DARK, 'bark')} />
      ))}
      {xs.slice(1).map((x, i) => (
        <Stick key={i} a={[xs[i]!, ropeY(xs[i]!), 0]} b={[x, ropeY(x), 0]} t={0.012} m={rope} />
      ))}
      {/* striped towel */}
      {[0, 1, 2, 3].map((i) => (
        <B
          key={i}
          s={[0.12, 0.55, 0.02]}
          p={[-0.6 + i * 0.12, ropeY(-0.6) - 0.28, 0]}
          m={i % 2 ? mat('#f0f0f0') : mat('#d64545')}
        />
      ))}
      {/* pair of socks */}
      {[0.35, 0.6].map((x) => (
        <group key={x}>
          <B s={[0.1, 0.3, 0.03]} p={[x, ropeY(x) - 0.16, 0]} m={sock} />
          <B s={[0.18, 0.08, 0.03]} p={[x + 0.04, ropeY(x) - 0.31, 0]} m={sock} />
        </group>
      ))}
      {[-0.6, -0.27, 0.35, 0.6].map((x) => (
        <B key={x} s={[0.03, 0.06, 0.04]} p={[x, ropeY(x), 0]} m={pin} />
      ))}
    </>
  );
}

const PROPS: Record<DecorKind, () => ReactNode> = {
  camp: Camp,
  woodpile: Woodpile,
  kitchen: Kitchen,
  canoe: Canoe,
  clothesline: Clothesline,
};

/** Static camp props around the clearing, at their `decorLayout()` placements (solids come from there too). */
export function Decor() {
  return (
    <>
      {decorLayout().map(({ kind, x, z, yaw }) => {
        const Prop = PROPS[kind];
        return (
          <group key={kind} name={`decor-${kind}`} position={[x, 0, z]} rotation-y={yaw}>
            <Prop />
          </group>
        );
      })}
    </>
  );
}
