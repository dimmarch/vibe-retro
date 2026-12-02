import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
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
import {
  FOREST_WALL,
  forestLayout,
  LOG,
  LOG_CENTRE_Y,
  LOG_TOP,
  logLayout,
  rng,
  TABLE_TOP_SIZE,
  type LayoutBox,
} from './layout';
import { FOG_COLOR } from './SceneCanvas';
import { Campfire, glowSpriteMaterial } from './Campfire';
import { Creatures } from './CreatureFigures';
import { Decor } from './Decor';
import { PinMesh } from './Pin';
import { makeLogEndTexture, makePixelTexture, makeTiledTexture } from './textures';

/** `userData.interact` tags of interactable meshes (raycast targets of the F action). */
export const INTERACTABLE_NAMES = {
  table: (t: CardType) => `table:${t}` as const,
  board: 'board',
  pinbox: 'pinbox',
  woodpile: 'woodpile',
  crate: 'crate',
  fire: 'fire',
  seat: (id: string) => `seat:${id}` as const,
} as const;

// ---- layout constants (metres) --------------------------------------------------------------
export { LOG_TOP };
const LOG_SEGMENTS = 10;
const GROUND_SIZE = 140;
const TABLE_TOP_Y = 0.86;

// ---- shared geometry & materials ------------------------------------------------------------
const unitBox = new BoxGeometry(1, 1, 1);
const PIN_BOX_SCALE = 0.7;
const PIN_BOX_YAW = 0.3;

const geo = {
  // Long axis along local X (cut ends on ±X).
  log: new CylinderGeometry(LOG.radius, LOG.radius, LOG.length, LOG_SEGMENTS).rotateZ(Math.PI / 2),
  /** One seat = one half of a log: the raycast target; its bounds give the highlight box. */
  seat: new CylinderGeometry(LOG.radius, LOG.radius, LOG.length / 2, LOG_SEGMENTS).rotateZ(Math.PI / 2),
  ground: new PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
  tableTop: new BoxGeometry(TABLE_TOP_SIZE.w, 0.08, TABLE_TOP_SIZE.d),
  tableLeg: new BoxGeometry(0.1, TABLE_TOP_Y - 0.04, 0.1),
  /** Invisible aim target over a stack of cards. */
  stack: new BoxGeometry(0.38, 0.06, 0.38),
  card: new BoxGeometry(0.26, 0.02, 0.26),
  wall: new CylinderGeometry(FOREST_WALL.radius, FOREST_WALL.radius, FOREST_WALL.height, 48, 1, true),
  lantern: new BoxGeometry(0.18, 0.24, 0.18),
  pinBox: new BoxGeometry(0.4, 0.12, 0.25),
  pinBoxLid: new BoxGeometry(0.42, 0.02, 0.27),
  /** Invisible aim target over the pin box. */
  pinBoxHit: new BoxGeometry(0.5, 0.25, 0.26),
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
  logEnd: new MeshLambertMaterial({ map: makeLogEndTexture() }),
  hitbox: new MeshBasicMaterial({ visible: false }),
  pinBox: new MeshLambertMaterial({ color: '#7a5230' }),
  pinBoxLid: new MeshLambertMaterial({ color: '#d9b36a', emissive: new Color('#d9b36a'), emissiveIntensity: 0.2 }),
  trunk: new MeshLambertMaterial({ map: makeTiledTexture('bark', '#5a3c22', 1, 3, 9) }),
  leaves: new MeshLambertMaterial({ map: makeTiledTexture('leaves', '#ffffff', 2, 2, 11) }),
  rock: new MeshLambertMaterial({ map: makePixelTexture('stone', '#948d82', 6) }),
  tableTop: new MeshLambertMaterial({ map: makeTiledTexture('planks', '#a87444', 2, 1, 8) }),
  tableLeg: new MeshLambertMaterial({ map: makePixelTexture('planks', '#6e4626', 8) }),
  lantern: new MeshBasicMaterial({ color: '#ffd27a', toneMapped: false }),
  firefly: new MeshBasicMaterial({ color: '#d9ff7a', toneMapped: false, fog: false }),
  // Same colour as the fog: the backdrop merges with the fully fogged far forest.
  backdrop: new MeshBasicMaterial({ color: FOG_COLOR, fog: false, side: BackSide }),
  silhouette: new MeshBasicMaterial({ color: FOG_COLOR, fog: false }),
};
// CylinderGeometry groups: side, top cap, bottom cap (the caps are the cut ends on ±X).
const logMaterials: Material[] = [mat.bark, mat.logEnd, mat.logEnd];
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
const lanternGlow = glowSpriteMaterial('#ffc27a', 0.6);

// ---- static pieces --------------------------------------------------------------------------
function Logs() {
  const logs = useMemo(logLayout, []);
  return (
    <>
      {logs.map((l) => (
        <group key={l.log} position={[l.x, LOG_CENTRE_Y, l.z]} rotation-y={l.yaw}>
          <mesh geometry={geo.log} material={logMaterials} />
          {SEATS.filter((s) => s.log === l.log).map((s) => {
            // Which half of the log: the seat's side along local X, i.e. world (cos yaw, −sin yaw).
            const lx = (s.pos[0] - l.x) * Math.cos(l.yaw) - (s.pos[1] - l.z) * Math.sin(l.yaw);
            return (
              <mesh
                key={s.id}
                geometry={geo.seat}
                material={mat.hitbox}
                position-x={(Math.sign(lx) * LOG.length) / 4}
                userData={{ interact: INTERACTABLE_NAMES.seat(s.id) }}
              />
            );
          })}
        </group>
      ))}
    </>
  );
}

/** Yaw of each type's card on the table: every card lies at its own angle. */
const CARD_YAW: Record<CardType, number> = { good: -0.35, bad: 0.12, idea: 0.5 };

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
        <group key={t} position={[(i - 1) * 0.5, TABLE_TOP_Y + 0.04, 0.08]}>
          <mesh
            name={`table-card:${t}`}
            geometry={geo.card}
            material={stackMaterials[t]}
            position-y={0.01}
            rotation-y={CARD_YAW[t]}
          />
          <mesh
            geometry={geo.stack}
            material={mat.hitbox}
            position-y={0.03}
            userData={{ interact: INTERACTABLE_NAMES.table(t) }}
          />
        </group>
      ))}
      {/* Pin box at the far-left corner seen from the fire side (+Z is the fire side, so far = -Z, left = -X),
          scaled down about its bottom and turned a little, so it reads as an object set down on the table. */}
      <group
        position={[-(TABLE_TOP_SIZE.w / 2 - 0.3), TABLE_TOP_Y + 0.04, -0.26]}
        rotation-y={PIN_BOX_YAW}
        scale={PIN_BOX_SCALE}
      >
        <mesh geometry={geo.pinBox} material={mat.pinBox} position-y={0.06} />
        <mesh geometry={geo.pinBoxLid} material={mat.pinBoxLid} position-y={0.13} />
        {[-0.12, 0, 0.12].map((x, i) => (
          <group key={x} position={[x, 0.14, 0]} rotation-z={(1 - i) * 0.25}>
            <PinMesh scale={1} />
          </group>
        ))}
        <mesh
          geometry={geo.pinBoxHit}
          material={mat.hitbox}
          position-y={0.125}
          userData={{ interact: INTERACTABLE_NAMES.pinbox }}
        />
      </group>
      {/* Lantern beside the box, towards the table centre; its warm light also lights the box. */}
      <group position={[-0.16, TABLE_TOP_Y + 0.04 + 0.12, -0.26]}>
        <mesh geometry={geo.lantern} material={mat.lantern} />
        <sprite material={lanternGlow} scale={[1.4, 1.4, 1.4]} />
        <pointLight color="#ffc27a" distance={2.5} intensity={1.5} decay={2} position-y={0.2} />
      </group>
    </group>
  );
}

type Box = LayoutBox & { color?: Color };

const withColor = (boxes: LayoutBox[]): Box[] =>
  boxes.map((b) => (b.tint ? { ...b, color: new Color(b.tint.base).multiplyScalar(b.tint.k) } : b));

/** Deterministic forest from the shared layout (also used by collision.ts). */
function useForest() {
  return useMemo(() => {
    const f = forestLayout();
    return {
      trunks: f.trunks,
      branches: f.branches,
      silhouettes: f.silhouettes,
      leaves: withColor([...f.crowns, ...f.bushes]),
      rocks: f.rocks,
      dirt: withColor(f.dirt),
    };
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
  const { trunks, branches, silhouettes, leaves, rocks, dirt } = useForest();
  return (
    <group name="forest">
      <mesh geometry={geo.wall} material={mat.backdrop} position-y={FOREST_WALL.height / 2} />
      <Boxes boxes={silhouettes} material={mat.silhouette} />
      <Boxes boxes={trunks} material={mat.trunk} />
      <Boxes boxes={branches} material={mat.trunk} />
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

/** The campfire clearing: lights, sky, ground, logs with seat hitboxes, fire, forest, table, decor and board. */
export function World({ idle = false, boardContent }: WorldProps) {
  return (
    <>
      <ambientLight color="#5a6ad8" intensity={0.04} />
      <hemisphereLight args={['#5568c0', '#22301a', 0.08]} />
      <directionalLight position={MOON_POS} color="#a8b8ff" intensity={0.17} />

      <Sky />
      <mesh geometry={geo.ground} material={mat.ground} rotation-x={-Math.PI / 2} />

      <Campfire />
      <Logs />
      <Forest />
      <Fireflies />
      <Table />
      <Decor />
      <Creatures human={!idle} />
      <Board interact={INTERACTABLE_NAMES.board}>{boardContent}</Board>

      {idle && <IdleOrbit />}
    </>
  );
}
