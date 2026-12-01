import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  NearestMipmapLinearFilter,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SpriteMaterial,
  SRGBColorSpace,
  type Material,
} from 'three';
import { CARD_TYPES, CARD_TYPE_COLORS, SEATS, TABLE, type CardType } from '@campfire/shared';
import { Board } from './Board';
import { Campfire, glowSpriteMaterial } from './Campfire';
import { makePixelTexture, makeTiledTexture } from './textures';

/** `userData.interact` tags of interactable meshes (raycast targets of the F action). */
export const INTERACTABLE_NAMES = {
  table: (t: CardType) => `table:${t}` as const,
  board: 'board',
  seat: (id: string) => `seat:${id}` as const,
} as const;

// ---- layout constants (metres) --------------------------------------------------------------
export const LOG_TOP = 0.26; // seat height: top surface of the logs
const LOG = { length: 1.8, depth: 0.36 };
const SEAT_HITBOX = { w: 0.5, h: 0.6, d: 0.5 };
const TREE = { count: 52, inner: 13, outer: 25, seed: 1337 };
const GROUND_SIZE = 140;
const TABLE_TOP_Y = 0.86;

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---- shared geometry & materials ------------------------------------------------------------
const unitBox = new BoxGeometry(1, 1, 1);
const geo = {
  log: new BoxGeometry(LOG.length, LOG_TOP, LOG.depth),
  seat: new BoxGeometry(SEAT_HITBOX.w, SEAT_HITBOX.h, SEAT_HITBOX.d),
  ground: new PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
  tableTop: new BoxGeometry(1.6, 0.08, 0.8),
  tableLeg: new BoxGeometry(0.1, TABLE_TOP_Y - 0.04, 0.1),
  stack: new BoxGeometry(0.3, 0.1, 0.22),
  lantern: new BoxGeometry(0.12, 0.16, 0.12),
};

function groundTexture(): CanvasTexture {
  // Own clone with mipmaps: crisp pixels up close, no shimmer towards the horizon.
  const tex = makePixelTexture('grass', '#5d8f3b').clone();
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(GROUND_SIZE, GROUND_SIZE);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

const mat = {
  ground: new MeshLambertMaterial({ map: groundTexture() }),
  clearing: new MeshLambertMaterial({ map: makePixelTexture('stone', '#6e5a44', 2) }),
  bark: new MeshLambertMaterial({ map: makePixelTexture('bark', '#6b4628', 3) }),
  logEnd: new MeshLambertMaterial({ map: makePixelTexture('planks', '#b58a58', 4) }),
  hitbox: new MeshBasicMaterial({ visible: false }),
  trunk: new MeshLambertMaterial({ map: makeTiledTexture('bark', '#5a3c22', 1, 3, 9) }),
  leaves: new MeshLambertMaterial({ map: makeTiledTexture('leaves', '#ffffff', 2, 2, 11) }),
  rock: new MeshLambertMaterial({ map: makePixelTexture('stone', '#948d82', 6) }),
  tableTop: new MeshLambertMaterial({ map: makeTiledTexture('planks', '#a87444', 2, 1, 8) }),
  tableLeg: new MeshLambertMaterial({ map: makePixelTexture('planks', '#6e4626', 8) }),
  lantern: new MeshBasicMaterial({ color: '#ffd27a', toneMapped: false }),
  firefly: new MeshBasicMaterial({ color: '#d9ff7a', toneMapped: false, fog: false }),
};
// BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z — cut ends on ±X.
const logMaterials: Material[] = [mat.logEnd, mat.logEnd, mat.bark, mat.bark, mat.bark, mat.bark];
const stackMaterials = Object.fromEntries(
  CARD_TYPES.map((t) => [
    t,
    new MeshLambertMaterial({
      map: makePixelTexture('cloth', CARD_TYPE_COLORS[t], 21),
      emissive: new Color(CARD_TYPE_COLORS[t]),
      emissiveIntensity: 0.25,
    }),
  ]),
) as Record<CardType, MeshLambertMaterial>;
const lanternGlow = glowSpriteMaterial('#ffc27a', 0.55);

// ---- static pieces --------------------------------------------------------------------------
function Logs() {
  const logs = useMemo(
    () =>
      Array.from(new Set(SEATS.map((s) => s.log))).map((log) => {
        const seats = SEATS.filter((s) => s.log === log);
        const x = seats.reduce((a, s) => a + s.pos[0], 0) / seats.length;
        const z = seats.reduce((a, s) => a + s.pos[1], 0) / seats.length;
        // Long axis (local X) runs along the tangent: perpendicular to the radius.
        return { log, x, z, yaw: Math.atan2(-x, -z) };
      }),
    [],
  );
  return (
    <>
      {logs.map((l) => (
        <mesh
          key={l.log}
          geometry={geo.log}
          material={logMaterials}
          position={[l.x, LOG_TOP / 2, l.z]}
          rotation-y={l.yaw}
        />
      ))}
      {SEATS.map((s) => (
        <mesh
          key={s.id}
          geometry={geo.seat}
          material={mat.hitbox}
          position={[s.pos[0], LOG_TOP + SEAT_HITBOX.h / 2, s.pos[1]]}
          rotation-y={s.yaw}
          userData={{ interact: INTERACTABLE_NAMES.seat(s.id) }}
        />
      ))}
    </>
  );
}

function Table() {
  const legX = 0.7;
  const legZ = 0.32;
  return (
    <group name="table" position={[TABLE.pos[0], 0, TABLE.pos[1]]} rotation-y={TABLE.yaw}>
      <mesh geometry={geo.tableTop} material={mat.tableTop} position-y={TABLE_TOP_Y} />
      {[
        [-legX, -legZ],
        [legX, -legZ],
        [-legX, legZ],
        [legX, legZ],
      ].map(([x, z]) => (
        <mesh
          key={`${x}${z}`}
          geometry={geo.tableLeg}
          material={mat.tableLeg}
          position={[x!, (TABLE_TOP_Y - 0.04) / 2, z!]}
        />
      ))}
      {CARD_TYPES.map((t, i) => (
        <mesh
          key={t}
          geometry={geo.stack}
          material={stackMaterials[t]}
          position={[(i - 1) * 0.45, TABLE_TOP_Y + 0.04 + 0.05, 0.08]}
          rotation-y={(i - 1) * 0.08}
          userData={{ interact: INTERACTABLE_NAMES.table(t) }}
        />
      ))}
      <group position={[0, TABLE_TOP_Y + 0.04 + 0.08, -0.27]}>
        <mesh geometry={geo.lantern} material={mat.lantern} />
        <sprite material={lanternGlow} scale={[1, 1, 1]} />
      </group>
    </group>
  );
}

type Box = { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; color?: Color };

/** Deterministic forest: trees in a 13–25 m ring, bushes and rocks at the clearing edge. */
function useForest() {
  return useMemo(() => {
    const r = rng(TREE.seed);
    const trunks: Box[] = [];
    const leaves: Box[] = [];
    const rocks: Box[] = [];
    const green = (base: string, spread = 0.18) => {
      const c = new Color(base);
      const k = 1 - spread / 2 + r() * spread;
      return c.multiplyScalar(k);
    };
    for (let i = 0; i < TREE.count; i++) {
      const a = (i / TREE.count) * Math.PI * 2 + (r() - 0.5) * 0.25;
      const d = TREE.inner + r() * (TREE.outer - TREE.inner);
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d;
      const yaw = (r() - 0.5) * 0.4;
      if (r() < 0.55) {
        // Pine: thin trunk, stacked shrinking leaf layers.
        const trunkH = 1.4 + r() * 0.8;
        const tw = 0.45 + r() * 0.15;
        trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
        let y = trunkH;
        const tint = green('#2f6a3c');
        for (const [w, h] of [
          [2.8, 1.0],
          [2.1, 0.9],
          [1.4, 0.9],
          [0.7, 0.7],
        ] as const) {
          const s = 0.85 + r() * 0.3;
          leaves.push({ x, y: y + (h * s) / 2, z, w: w * s, h: h * s, d: w * s, yaw, color: tint });
          y += h * s;
        }
      } else {
        // Oak: taller trunk with a big blocky crown.
        const trunkH = 2.4 + r() * 1.6;
        const tw = 0.55 + r() * 0.2;
        trunks.push({ x, y: trunkH / 2, z, w: tw, h: trunkH, d: tw, yaw });
        const s = 2.4 + r() * 1.0;
        const tint = green('#4a8a3a');
        leaves.push({ x, y: trunkH + s * 0.35, z, w: s, h: s * 0.9, d: s, yaw, color: tint });
        leaves.push({
          x: x + (r() - 0.5) * 0.6,
          y: trunkH + s * 0.95,
          z: z + (r() - 0.5) * 0.6,
          w: s * 0.6,
          h: s * 0.5,
          d: s * 0.6,
          yaw,
          color: tint,
        });
      }
    }
    // Bushes just outside the walkable circle, rocks scattered on the clearing edge.
    for (let i = 0; i < 22; i++) {
      const a = r() * Math.PI * 2;
      const d = 11.5 + r() * 2;
      const s = 0.6 + r() * 0.6;
      leaves.push({
        x: Math.sin(a) * d,
        y: s * 0.4,
        z: Math.cos(a) * d,
        w: s * 1.3,
        h: s * 0.8,
        d: s,
        yaw: r() * 3,
        color: green('#3d7a35', 0.3),
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2;
      const d = 6 + r() * 6;
      const s = 0.2 + r() * 0.35;
      rocks.push({ x: Math.sin(a) * d, y: s * 0.3, z: Math.cos(a) * d, w: s * 1.2, h: s * 0.6, d: s, yaw: r() * 3 });
    }
    // Trampled dirt around the fire: a ragged disc of half-metre tiles.
    const dirt: Box[] = [];
    const cell = 0.5;
    for (let gx = -6; gx < 6; gx++) {
      for (let gz = -6; gz < 6; gz++) {
        const cx = (gx + 0.5) * cell;
        const cz = (gz + 0.5) * cell;
        if (Math.hypot(cx, cz) > 2.1 + r() * 0.6) continue;
        const k = 0.85 + r() * 0.25;
        dirt.push({ x: cx, y: 0.004, z: cz, w: cell, h: 0.006, d: cell, yaw: 0, color: new Color(k, k, k) });
      }
    }
    return { trunks, leaves, rocks, dirt };
  }, []);
}

function Boxes({ boxes, material }: { boxes: Box[]; material: Material }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    boxes.forEach((b, i) => {
      o.position.set(b.x, b.y, b.z);
      o.rotation.set(0, b.yaw, 0);
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      if (b.color) mesh.setColorAt(i, b.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boxes]);
  return <instancedMesh ref={ref} args={[unitBox, material, boxes.length]} />;
}

function Forest() {
  const { trunks, leaves, rocks, dirt } = useForest();
  return (
    <group name="forest">
      <Boxes boxes={trunks} material={mat.trunk} />
      <Boxes boxes={leaves} material={mat.leaves} />
      <Boxes boxes={rocks} material={mat.rock} />
      <Boxes boxes={dirt} material={mat.clearing} />
    </group>
  );
}

const FIREFLY_COUNT = 24;
function Fireflies() {
  const ref = useRef<InstancedMesh>(null);
  const flies = useMemo(() => {
    const r = rng(7);
    return Array.from({ length: FIREFLY_COUNT }, () => ({
      a: r() * Math.PI * 2,
      d: 6 + r() * 9,
      y: 0.6 + r() * 2,
      speed: (0.03 + r() * 0.05) * (r() < 0.5 ? -1 : 1),
      phase: r() * 10,
    }));
  }, []);
  const o = useMemo(() => new Object3D(), []);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const t = clock.elapsedTime;
    flies.forEach((f, i) => {
      const a = f.a + t * f.speed;
      o.position.set(
        Math.sin(a) * f.d + Math.sin(t * 0.7 + f.phase) * 0.6,
        f.y + Math.sin(t * 1.1 + f.phase) * 0.3,
        Math.cos(a) * f.d,
      );
      const blink = Math.max(0, Math.sin(t * 1.5 + f.phase));
      o.scale.setScalar(0.05 * blink);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[unitBox, mat.firefly, FIREFLY_COUNT]} frustumCulled={false} />;
}

// Blocky pixel moon, drawn once into a 16×16 canvas.
const moonMaterial = (() => {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5);
        if (d > 7.5) continue;
        const crater =
          (x - 5) ** 2 + (y - 6) ** 2 < 4 || (x - 10) ** 2 + (y - 10) ** 2 < 3 || (x - 9) ** 2 + (y - 4) ** 2 < 1.5;
        ctx.fillStyle = crater ? '#c9cfe0' : d > 6.5 ? '#dfe4f2' : '#f2f4fb';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = SRGBColorSpace;
  return new SpriteMaterial({ map: tex, fog: false, toneMapped: false, transparent: true });
})();
const moonGlow = glowSpriteMaterial('#7f95ff', 0.25);
const MOON_POS: [number, number, number] = [-34, 24, -50];

function Sky() {
  return (
    <>
      <Stars radius={60} depth={12} count={2500} factor={4} saturation={0} fade speed={0.4} />
      <sprite material={moonMaterial} position={MOON_POS} scale={[7, 7, 1]} />
      <sprite material={moonGlow} position={MOON_POS} scale={[26, 26, 1]} />
    </>
  );
}

function IdleOrbit() {
  useFrame(({ camera, clock }) => {
    const a = clock.elapsedTime * 0.05 + 0.6;
    // High and looking above the fire, so the flames sit below the centred menu panel.
    camera.position.set(Math.sin(a) * 10.5, 4.6 + Math.sin(clock.elapsedTime * 0.11) * 0.3, Math.cos(a) * 10.5);
    camera.lookAt(0, 3.4, 0);
  });
  return null;
}

type WorldProps = {
  /** Home background: no players, camera slowly orbits the fire. */
  idle?: boolean;
  /** Rendered in the board's card area (see BOARD_SURFACE in ./Board). */
  boardContent?: ReactNode;
};

/** The campfire clearing: lights, sky, ground, logs with seat hitboxes, fire, forest, table and board. */
export function World({ idle = false, boardContent }: WorldProps) {
  return (
    <>
      <ambientLight color="#5a6ad8" intensity={0.25} />
      <hemisphereLight args={['#5568c0', '#22301a', 0.45]} />
      <directionalLight position={MOON_POS} color="#a8b8ff" intensity={0.7} />

      <Sky />
      <mesh geometry={geo.ground} material={mat.ground} rotation-x={-Math.PI / 2} />

      <Campfire />
      <Logs />
      <Forest />
      <Fireflies />
      <Table />
      <Board interact={INTERACTABLE_NAMES.board}>{boardContent}</Board>

      {idle && <IdleOrbit />}
    </>
  );
}
