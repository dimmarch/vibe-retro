import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Box3, Vector3, type Mesh, type Object3D } from 'three';
import { BOTTOM_KINDS, TOP_KINDS, type Outfit } from '@campfire/shared';
import { Character } from '../scene/Character';
import { BACKS, gearPreview, HATS, NECK_ITEMS, WAIST_ITEMS, type Gear } from '../scene/gearMix';
import { LOG, LOG_CENTRE_Y } from '../scene/layout';

/*
 * Dev-only accessory gallery (route /dev/gear, never in the production bundle): every accessory of every slot
 * on the body, standing and seated (on a log), with the different tops and bottoms. Fixed `Gear` objects, no
 * gearFor. The camera stays put; the "view" buttons turn every character instead, so side/back views of a row
 * don't hide characters behind each other. Below the canvas: overlaps between accessories and the body or other
 * accessories (oriented boxes, penetration deeper than 5 mm), for spotting clipping.
 */

type Cell = { label: string; gear: Partial<Gear>; outfit?: Partial<Outfit> };
type Section = { id: string; title: string; rows: { label: string; cells: Cell[] }[] };

const OUTFIT: Outfit = { top: 'tshirt', topColor: 'teal', bottom: 'jeans', bottomColor: 'gray' };
const COLORS = { hatColor: '#d64545', gearColor: '#e8832a' } as const;
const POSES = [false, true] as const;

const SECTIONS: Section[] = [
  {
    id: 'hat',
    title: 'Hats',
    rows: [{ label: 'hat', cells: (['none', ...HATS] as const).map((hat) => ({ label: hat, gear: { hat } })) }],
  },
  {
    id: 'back',
    title: 'Back × top',
    rows: BACKS.map((back) => ({
      label: back,
      cells: TOP_KINDS.map((top) => ({ label: top, gear: { back }, outfit: { top } })),
    })),
  },
  {
    id: 'neck',
    title: 'Neck × top',
    rows: NECK_ITEMS.map((neck) => ({
      label: neck,
      cells: TOP_KINDS.map((top) => ({ label: top, gear: { neck }, outfit: { top } })),
    })),
  },
  {
    id: 'waist',
    title: 'Waist × bottom',
    rows: WAIST_ITEMS.map((waist) => ({
      label: waist,
      cells: BOTTOM_KINDS.map((bottom) => ({ label: bottom, gear: { waist }, outfit: { bottom } })),
    })),
  },
  {
    id: 'glasses',
    title: 'Glasses × hat',
    rows: [
      {
        label: 'glasses',
        cells: (['none', ...HATS] as const).map((hat) => ({ label: hat, gear: { hat, face: 'glasses' } })),
      },
    ],
  },
  {
    id: 'blanket',
    title: 'Blanket × neck (× top, waist)',
    rows: (['none', ...NECK_ITEMS] as const).map((neck) => ({
      label: neck,
      cells: (['tshirt', 'hoodie'] as const).flatMap((top) =>
        (['none', ...WAIST_ITEMS] as const).map((waist) => ({
          label: `${top}/${waist}`,
          gear: { shoulders: 'blanket', neck, waist },
          outfit: { top },
        })),
      ),
    })),
  },
  {
    id: 'combo',
    title: 'Combos (back + neck + waist + hat)',
    rows: BACKS.map((back) => ({
      label: back,
      cells: NECK_ITEMS.map((neck, i) => ({
        label: neck,
        gear: { back, neck, waist: WAIST_ITEMS[i % 2], hat: HATS[i + 1], face: i % 2 ? 'glasses' : 'none' },
        outfit: { top: TOP_KINDS[i % TOP_KINDS.length] },
      })),
    })),
  },
];

const VIEWS = { front: 0, side: -Math.PI / 2, back: Math.PI, '3/4': -Math.PI / 4 } as const;
type View = keyof typeof VIEWS;

const CELL_W = 1.25;
const ROW_H = 2.4;

// ---- overlap check -------------------------------------------------------------------------------
/** Slot of an accessory mesh (`gear:<slot>` ancestor), 'hair', or null for the body. */
function partOf(o: Object3D, stop: Object3D): string | null {
  for (let p: Object3D | null = o.parent; p && p !== stop; p = p.parent) {
    if (p.name.startsWith('gear:') || p.name === 'hair') return p.name;
  }
  return null;
}
/** Contacts by design: hats sit over the head/hair, wraps go around the torso top and meet the head. */
const INTENDED: [string, string][] = [
  ['gear:hat', 'head'],
  ['gear:face', 'hair'],
  ['gear:face', 'head'],
  ['gear:neck', 'torso'],
  ['gear:neck', 'head'],
  ['gear:blanket', 'torso'],
  ['gear:blanket', 'head'],
];
/** Penetrations shallower than this (metres) are contact, not clipping. */
const TOL = 0.005;

type Box = { c: Vector3; u: [Vector3, Vector3, Vector3]; e: [number, number, number] };

/** World-space oriented box of a mesh's geometry bounds (cylinders count as their bounding box). */
function boxOf(mesh: Mesh): Box {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox as Box3;
  const m = mesh.matrixWorld;
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  m.extractBasis(x, y, z);
  const half = bb.getSize(new Vector3()).multiplyScalar(0.5);
  const e: [number, number, number] = [half.x * x.length(), half.y * y.length(), half.z * z.length()];
  return { c: bb.getCenter(new Vector3()).applyMatrix4(m), u: [x.normalize(), y.normalize(), z.normalize()], e };
}

/** Penetration depth of two oriented boxes along their least-overlapping separating axis (≤ 0: apart). */
function depth(a: Box, b: Box): number {
  const t = b.c.clone().sub(a.c);
  const axes: Vector3[] = [...a.u, ...b.u];
  for (const p of a.u) for (const q of b.u) {
    const n = p.clone().cross(q);
    if (n.lengthSq() > 1e-8) axes.push(n.normalize());
  }
  let min = Infinity;
  for (const n of axes) {
    const ra = a.e[0] * Math.abs(a.u[0].dot(n)) + a.e[1] * Math.abs(a.u[1].dot(n)) + a.e[2] * Math.abs(a.u[2].dot(n));
    const rb = b.e[0] * Math.abs(b.u[0].dot(n)) + b.e[1] * Math.abs(b.u[1].dot(n)) + b.e[2] * Math.abs(b.u[2].dot(n));
    min = Math.min(min, ra + rb - Math.abs(t.dot(n)));
    if (min <= 0) return min;
  }
  return min;
}

function overlapsIn(cell: Object3D): string[] {
  const parts: { key: string; box: Box }[] = [];
  cell.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    parts.push({ key: partOf(mesh, cell) ?? (mesh.name || 'body'), box: boxOf(mesh) });
  });
  const found = new Map<string, { d: number; what: string }>();
  const origin = new Vector3().setFromMatrixPosition(cell.matrixWorld);
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i]!;
      const b = parts[j]!;
      if (a.key === b.key) continue;
      if (!a.key.startsWith('gear:') && !b.key.startsWith('gear:')) continue; // body vs body
      if (INTENDED.some(([x, y]) => (x === a.key && y === b.key) || (x === b.key && y === a.key))) continue;
      const d = depth(a.box, b.box);
      if (d <= TOL) continue;
      const k = [a.key, b.key].sort().join(' × ');
      const prev = found.get(k);
      const g = a.key.startsWith('gear:') ? a : b;
      const at = g.box.c.clone().sub(origin);
      if (!prev || d > prev.d) found.set(k, { d, what: `${g.box.e.map((e) => (e * 2).toFixed(2)).join('×')} at ${at.toArray().map((n) => n.toFixed(2)).join(',')}` });
    }
  // `what`: size and centre (cell frame) of the accessory box involved, to find it in Gear.tsx.
  return [...found].map(([k, { d, what }]) => `${k} ${(d * 100).toFixed(1)}cm (${what})`);
}

function OverlapProbe({ onResult, deps }: { onResult: (lines: string[]) => void; deps: string }) {
  const scene = useThree((s) => s.scene);
  const [frames, setFrames] = useState(0);
  useEffect(() => setFrames(0), [deps]);
  useFrame(() => {
    if (frames > 8) return;
    if (frames === 8) {
      scene.updateMatrixWorld(true);
      const lines: string[] = [];
      scene.traverse((o) => {
        if (!o.userData.cell) return;
        for (const hit of overlapsIn(o)) lines.push(`${o.userData.cell as string}: ${hit}`);
      });
      onResult(lines);
    }
    setFrames(frames + 1);
  });
  return null;
}

// ---- gallery ------------------------------------------------------------------------------------
function FitCamera({ w, h }: { w: number; h: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const zoom = Math.min(size.width / w, size.height / h);
    camera.zoom = zoom;
    camera.position.set(w / 2 - CELL_W / 2, -h / 2 + ROW_H - 0.3, 10);
    camera.lookAt(camera.position.x, camera.position.y, 0);
    camera.updateProjectionMatrix();
  }, [camera, size, w, h]);
  return null;
}

export default function GearGallery() {
  const [sectionId, setSectionId] = useState(() => new URLSearchParams(location.search).get('s') ?? 'hat');
  const [view, setView] = useState<View>(() => (new URLSearchParams(location.search).get('v') as View) ?? 'front');
  const [overlaps, setOverlaps] = useState<string[] | null>(null);
  const section = SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0]!;
  const cols = Math.max(...section.rows.map((r) => r.cells.length)) * POSES.length;
  const w = cols * CELL_W;
  const h = section.rows.length * ROW_H;
  const yaw = VIEWS[view] ?? 0;

  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set('s', section.id);
    url.searchParams.set('v', view);
    history.replaceState(null, '', url);
    setOverlaps(null);
  }, [section.id, view]);

  const cells = useMemo(
    () =>
      section.rows.flatMap((row, r) =>
        row.cells.flatMap((cell, c) =>
          POSES.map((seated, p) => ({
            key: `${row.label}|${cell.label}|${seated ? 'seated' : 'standing'}`,
            x: (c * POSES.length + p) * CELL_W,
            y: -r * ROW_H,
            seated,
            gear: gearPreview({ ...COLORS, ...cell.gear }),
            outfit: { ...OUTFIT, ...cell.outfit },
            name: `${row.label} ${cell.label}${seated ? ' ⌄' : ''}`,
          })),
        ),
      ),
    [section],
  );

  return (
    <div style={{ background: '#20262b', color: '#eee', minHeight: '100vh', font: '13px sans-serif' }}>
      <div style={{ padding: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {SECTIONS.map((s) => (
          <button key={s.id} onClick={() => setSectionId(s.id)} disabled={s.id === section.id}>
            {s.title}
          </button>
        ))}
        <span style={{ width: 16 }} />
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <button key={v} onClick={() => setView(v)} disabled={v === view}>
            {v}
          </button>
        ))}
      </div>
      <div data-testid="gear-canvas" style={{ width: '100%', aspectRatio: `${w} / ${h + 0.4}` }}>
        <Canvas orthographic gl={{ antialias: true, preserveDrawingBuffer: true }} camera={{ position: [0, 0, 10] }}>
          <color attach="background" args={['#5d6b73']} />
          <ambientLight intensity={1.3} />
          <directionalLight position={[3, 5, 6]} intensity={1.5} />
          <FitCamera w={w} h={h} />
          {cells.map((cell) => (
            <group key={cell.key} position={[cell.x, cell.y, 0]} userData={{ cell: cell.key }}>
              <group rotation-y={yaw}>
                <Character
                  outfit={cell.outfit}
                  avatarUrl={null}
                  gear={cell.gear}
                  seated={cell.seated}
                  name={cell.name}
                />
                {cell.seated && (
                  <mesh name="log" position-y={LOG_CENTRE_Y} rotation-z={Math.PI / 2}>
                    <cylinderGeometry args={[LOG.radius, LOG.radius, 0.9, 12]} />
                    <meshLambertMaterial color="#6b4628" transparent opacity={0.55} />
                  </mesh>
                )}
              </group>
            </group>
          ))}
          <OverlapProbe onResult={setOverlaps} deps={`${section.id}|${view}`} />
        </Canvas>
      </div>
      <pre data-testid="overlaps" style={{ padding: 8, whiteSpace: 'pre-wrap' }}>
        {overlaps === null
          ? 'checking…'
          : overlaps.length
            ? `${overlaps.length} overlaps:\n${overlaps.join('\n')}`
            : 'no overlaps'}
      </pre>
    </div>
  );
}
