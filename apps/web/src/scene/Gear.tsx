import type { ReactNode, Ref } from 'react';
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  SRGBColorSpace,
  type Group,
  type Material,
} from 'three';
import { HAIR_HEX, HAND_Y, HEAD, TORSO } from './body';
import { glowSpriteMaterial } from './Campfire';
import type { Gear } from './gearMix';
import { makePixelTexture, shadeHex, type PixelKind } from './textures';

/*
 * Accessory meshes in the Character's frames (metres, facing +Z):
 * - head parts: head group, origin at the neck, the head cube spans y 0..HEAD;
 * - body parts: body group, origin at the feet; torso centre y 1.0, front face z +0.13, back −0.13;
 * - hand parts: the right arm group (shoulder pivot), the hand's bottom at y HAND_Y.
 */
const F = TORSO.d / 2;
const BELT_Y = TORSO.y - TORSO.h / 2 + 0.035;

type V3 = [number, number, number];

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

const mats = new Map<string, Material>();
function mat(hex: string, kind: PixelKind = 'cloth'): Material {
  const k = `${kind}|${hex}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new MeshLambertMaterial({ map: makePixelTexture(kind, hex, 31) })));
  return m;
}
function glow(hex: string): Material {
  const k = `glow|${hex}`;
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new MeshBasicMaterial({ color: hex, toneMapped: false })));
  return m;
}

function canvasMat(key: string, draw: (ctx: CanvasRenderingContext2D) => void): Material {
  let m = mats.get(key);
  if (m) return m;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const tex = new CanvasTexture(canvas);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = SRGBColorSpace;
  mats.set(key, (m = new MeshLambertMaterial({ map: tex })));
  return m;
}
const plaid = () =>
  canvasMat('plaid', (x) => {
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 16; j++) {
        const a = i % 8 < 3;
        const b = j % 8 < 3;
        x.fillStyle = a && b ? '#5a1c14' : a || b ? '#8a2e22' : '#b5432f';
        x.fillRect(i, j, 1, 1);
      }
  });
const mapPaper = () =>
  canvasMat('map', (x) => {
    x.fillStyle = '#e9dcb4';
    x.fillRect(0, 0, 16, 16);
    x.fillStyle = '#7aa36a';
    x.fillRect(2, 3, 6, 5);
    x.fillRect(9, 9, 5, 4);
    x.fillStyle = '#4f7fb8';
    for (let i = 0; i < 16; i++) x.fillRect(i, 10 + Math.round(Math.sin(i / 2) * 1.5), 1, 1);
    x.fillStyle = '#c8442f';
    x.fillRect(11, 4, 2, 2);
  });

const lampGlow = glowSpriteMaterial('#fff1c8', 0.55);
const lanternGlow = glowSpriteMaterial('#ffb35a', 0.7);

const DARK = '#2e2a22';
/** Cylinder rotations: axis along Z (pointing forward) / along X (lying sideways). */
const FORWARD: V3 = [Math.PI / 2, 0, 0];
const SIDEWAYS: V3 = [0, 0, Math.PI / 2];
const METAL = '#9aa0a8';

function B({ s, p, m, r }: { s: V3; p: V3; m: Material; r?: V3 }) {
  return <mesh geometry={boxGeo(...s)} material={m} position={p} rotation={r} />;
}
function Cy({ radius, h, p, m, r, seg = 8 }: { radius: number; h: number; p: V3; m: Material; r?: V3; seg?: number }) {
  return <mesh geometry={cylGeo(radius, h, seg)} material={m} position={p} rotation={r} />;
}

// ---- head --------------------------------------------------------------------------------------
function Hair({ fringe, cap }: { fringe: boolean; cap: boolean }) {
  const hair = mat(HAIR_HEX, 'hair');
  return (
    <>
      {fringe && <B s={[HEAD + 0.04, 0.09, 0.05]} p={[0, HEAD - 0.06, HEAD / 2 + 0.02]} m={hair} />}
      {[-1, 1].map((s) => (
        <B key={s} s={[0.05, HEAD * 0.5, HEAD + 0.04]} p={[s * (HEAD / 2 + 0.02), HEAD * 0.72, -0.01]} m={hair} />
      ))}
      {cap && <B s={[HEAD + 0.04, 0.06, HEAD + 0.04]} p={[0, HEAD + 0.02, 0]} m={hair} />}
    </>
  );
}

export function HeadGear({ gear }: { gear: Gear }) {
  const c = gear.hatColor;
  const H = HEAD;
  const hat = (() => {
    switch (gear.hat) {
      case 'panama':
        return (
          <>
            <B s={[H + 0.26, 0.035, H + 0.26]} p={[0, H + 0.03, 0]} m={mat(c)} />
            <B s={[H + 0.04, 0.17, H + 0.04]} p={[0, H + 0.12, 0]} m={mat(c)} />
            <B s={[H + 0.06, 0.045, H + 0.06]} p={[0, H + 0.07, 0]} m={mat(shadeHex(c, 0.5))} />
          </>
        );
      case 'beanie':
        return (
          <>
            <B s={[H + 0.04, 0.22, H + 0.04]} p={[0, H - 0.01, 0]} m={mat(c)} />
            <B s={[H + 0.07, 0.08, H + 0.07]} p={[0, H - 0.1, 0]} m={mat(shadeHex(c, 0.3))} />
            <B s={[0.14, 0.14, 0.14]} p={[0, H + 0.17, 0]} m={mat('#efe9dc')} />
          </>
        );
      case 'cap':
        return (
          <>
            <B s={[H + 0.03, 0.13, H + 0.03]} p={[0, H, 0]} m={mat(c)} />
            <B s={[H * 0.8, 0.03, 0.22]} p={[0, H - 0.05, H / 2 + 0.1]} m={mat(shadeHex(c, 0.25))} />
            <B s={[0.06, 0.03, 0.06]} p={[0, H + 0.08, 0]} m={mat(shadeHex(c, 0.25))} />
          </>
        );
      case 'ranger':
        return (
          <>
            <B s={[H + 0.4, 0.03, H + 0.4]} p={[0, H + 0.03, 0]} m={mat(c)} />
            <B s={[H * 0.9, 0.22, H * 0.9]} p={[0, H + 0.14, 0]} m={mat(c)} />
            <B s={[H * 0.5, 0.04, H * 0.9]} p={[0, H + 0.26, 0]} m={mat(shadeHex(c, 0.2))} />
            <B s={[H * 0.92, 0.05, H * 0.92]} p={[0, H + 0.07, 0]} m={mat(DARK)} />
          </>
        );
      case 'headlamp':
        return (
          <>
            <B s={[H + 0.03, 0.05, H + 0.03]} p={[0, H - 0.02, 0]} m={mat(DARK)} />
            <B s={[0.12, 0.08, 0.05]} p={[0, H - 0.02, H / 2 + 0.05]} m={mat('#3a3a3a')} />
            <B s={[0.07, 0.05, 0.01]} p={[0, H - 0.02, H / 2 + 0.08]} m={glow('#fff6c8')} />
            <sprite material={lampGlow} position={[0, H - 0.02, H / 2 + 0.12]} scale={[0.45, 0.45, 1]} />
          </>
        );
      case 'ushanka':
        return (
          <>
            <B s={[H + 0.06, 0.18, H + 0.06]} p={[0, H + 0.02, 0]} m={mat(c)} />
            <B s={[H + 0.1, 0.1, 0.07]} p={[0, H - 0.03, H / 2 + 0.05]} m={mat(c, 'bark')} />
            <B s={[H + 0.1, 0.12, H + 0.1]} p={[0, H - 0.06, -0.02]} m={mat(c, 'bark')} />
            {[-1, 1].map((s) => (
              <B key={s} s={[0.07, 0.26, H * 0.6]} p={[s * (H / 2 + 0.05), H * 0.5, 0]} m={mat(c, 'bark')} />
            ))}
          </>
        );
      case 'bandana':
        return (
          <>
            <B s={[H + 0.03, 0.12, H + 0.03]} p={[0, H + 0.005, 0]} m={mat(c)} />
            <B s={[0.1, 0.1, 0.08]} p={[0, H - 0.05, -(H / 2 + 0.05)]} m={mat(c)} />
            <B s={[0.06, 0.16, 0.02]} p={[0.03, H - 0.16, -(H / 2 + 0.05)]} m={mat(c)} />
          </>
        );
      default:
        return null;
    }
  })();
  const covered = gear.hat === 'beanie' || gear.hat === 'cap' || gear.hat === 'ushanka';
  const topless = gear.hat === 'none' || gear.hat === 'headlamp';
  return (
    <>
      <Hair fringe={!covered} cap={topless} />
      {hat}
      {gear.face === 'glasses' && <Glasses />}
    </>
  );
}

function Glasses() {
  const m = mat('#1d1d1d');
  const z = HEAD / 2 + 0.015;
  const y = 0.28; // eye line of the 16×16 face
  return (
    <>
      {[-1, 1].map((s) => {
        const x = s * 0.094;
        return (
          <group key={s}>
            <B s={[0.13, 0.018, 0.02]} p={[x, y + 0.05, z]} m={m} />
            <B s={[0.13, 0.018, 0.02]} p={[x, y - 0.05, z]} m={m} />
            <B s={[0.018, 0.1, 0.02]} p={[x - 0.065, y, z]} m={m} />
            <B s={[0.018, 0.1, 0.02]} p={[x + 0.065, y, z]} m={m} />
            <B s={[0.015, 0.015, HEAD / 2]} p={[s * (HEAD / 2 + 0.01), y + 0.03, HEAD / 4]} m={m} />
          </group>
        );
      })}
      <B s={[0.06, 0.015, 0.02]} p={[0, y + 0.02, z]} m={m} />
    </>
  );
}

// ---- body --------------------------------------------------------------------------------------
function BigPack({ color }: { color: string }) {
  const pz = -(F + 0.11);
  return (
    <>
      <B s={[0.42, 0.56, 0.22]} p={[0, TORSO.y + 0.02, pz]} m={mat(color)} />
      <B s={[0.3, 0.18, 0.05]} p={[0, TORSO.y - 0.12, pz - 0.13]} m={mat(shadeHex(color, 0.25))} />
      <B s={[0.44, 0.06, 0.24]} p={[0, TORSO.y + 0.26, pz]} m={mat(shadeHex(color, 0.25))} />
      {[-1, 1].map((s) => (
        <B key={s} s={[0.06, 0.5, 0.02]} p={[s * 0.13, TORSO.y + 0.03, F + 0.012]} m={mat(DARK)} />
      ))}
    </>
  );
}

function BackGear({ gear }: { gear: Gear }) {
  const c = gear.gearColor;
  const pz = -(F + 0.11);
  switch (gear.back) {
    case 'hiking':
      return (
        <>
          <BigPack color={c} />
          <Cy radius={0.11} h={0.52} p={[0, TORSO.y + 0.41, pz]} r={[0, 0, Math.PI / 2]} m={mat('#2f6fa3')} />
        </>
      );
    case 'expedition':
      return (
        <>
          <BigPack color={c} />
          <Cy radius={0.08} h={0.62} p={[0, TORSO.y - 0.32, pz]} r={[0, 0, Math.PI / 2]} m={mat('#e6c235')} />
          <Cy radius={0.09} h={0.11} p={[0.27, TORSO.y - 0.1, pz]} m={mat(METAL, 'stone')} seg={10} />
          <B s={[0.12, 0.02, 0.02]} p={[0.27, TORSO.y - 0.03, pz]} m={mat('#3a3a3a')} />
        </>
      );
    case 'day': {
      const dz = -(F + 0.075);
      return (
        <>
          <B s={[0.36, 0.4, 0.15]} p={[0, TORSO.y + 0.03, dz]} m={mat(c)} />
          <B s={[0.26, 0.14, 0.04]} p={[0, TORSO.y - 0.08, dz - 0.09]} m={mat(shadeHex(c, 0.3))} />
          {[-1, 1].map((s) => (
            <B key={s} s={[0.05, 0.42, 0.02]} p={[s * 0.12, TORSO.y + 0.04, F + 0.012]} m={mat(DARK)} />
          ))}
        </>
      );
    }
    case 'guitar': {
      const m = mat('#2b2b2b');
      return (
        <>
          <group position={[0, TORSO.y + 0.02, -(F + 0.07)]} rotation-z={0.35}>
            <B s={[0.42, 0.34, 0.1]} p={[0, -0.22, 0]} m={m} />
            <B s={[0.33, 0.26, 0.1]} p={[0, 0.06, 0]} m={m} />
            <B s={[0.08, 0.55, 0.06]} p={[0, 0.45, 0]} m={m} />
            <B s={[0.11, 0.13, 0.06]} p={[0, 0.78, 0]} m={m} />
          </group>
          <B s={[0.05, 0.72, 0.02]} p={[0, TORSO.y + 0.04, F + 0.012]} r={[0, 0, -0.62]} m={mat('#7a5a34')} />
        </>
      );
    }
    case 'firewood': {
      const rope = mat('#c9b07a');
      const logs: [number, number][] = [
        [-0.05, -0.16],
        [0.06, -0.16],
        [0, -0.06],
        [-0.08, 0.04],
        [0.07, 0.05],
        [0, 0.15],
      ];
      return (
        <group position={[0, TORSO.y, -(F + 0.1)]}>
          {logs.map(([z, y], i) => (
            <Cy
              key={i}
              radius={0.055}
              h={0.6 + (i % 3) * 0.08}
              p={[((i % 2) - 0.5) * 0.04, y, z * 0.6]}
              r={[0, 0, Math.PI / 2]}
              m={mat(i % 2 ? '#6b4628' : '#7a5232', 'bark')}
              seg={7}
            />
          ))}
          {[-1, 1].map((s) => (
            <group key={s}>
              <B s={[0.03, 0.42, 0.17]} p={[s * 0.16, 0, 0]} m={rope} />
              <B s={[0.05, 0.5, 0.02]} p={[s * 0.13, 0.03, F + 0.1 + 0.012]} m={rope} />
            </group>
          ))}
        </group>
      );
    }
    default:
      return null;
  }
}

function NeckGear({ gear }: { gear: Gear }) {
  switch (gear.neck) {
    case 'scarf': {
      const m = mat('#c8442f');
      return (
        <>
          <B s={[TORSO.w * 0.72, 0.09, TORSO.d + 0.07]} p={[0, TORSO.y + 0.27, 0]} m={m} />
          <B s={[0.09, 0.22, 0.03]} p={[0.11, TORSO.y + 0.14, F + 0.03]} m={m} />
        </>
      );
    }
    case 'kerchief': {
      const m = mat(gear.hatColor === '#d64545' ? '#3d6fd1' : '#c8442f');
      return (
        <>
          <B s={[TORSO.w * 0.6, 0.06, TORSO.d + 0.04]} p={[0, TORSO.y + 0.28, 0]} m={m} />
          <B s={[0.14, 0.14, 0.02]} p={[0, TORSO.y + 0.2, F + 0.02]} r={[0, 0, Math.PI / 4]} m={m} />
        </>
      );
    }
    case 'binoculars': {
      const m = mat(DARK, 'stone');
      return (
        <>
          {[-1, 1].map((s) => (
            <group key={s}>
              <Cy radius={0.045} h={0.13} p={[s * 0.055, TORSO.y + 0.08, F + 0.07]} r={[Math.PI / 2, 0, 0]} m={m} />
              <B s={[0.015, 0.22, 0.015]} p={[s * 0.1, TORSO.y + 0.2, F + 0.01]} m={m} />
            </group>
          ))}
        </>
      );
    }
    case 'camera':
      return (
        <>
          <B s={[0.2, 0.12, 0.07]} p={[0, TORSO.y + 0.06, F + 0.045]} m={mat(DARK)} />
          {/* lens barrel and glass, facing forward */}
          <Cy radius={0.045} h={0.06} p={[0, TORSO.y + 0.05, F + 0.1]} r={FORWARD} m={mat('#3a3a3a', 'stone')} seg={10} />
          <Cy radius={0.03} h={0.005} p={[0, TORSO.y + 0.05, F + 0.133]} r={FORWARD} m={glow('#5a7ab8')} seg={10} />
          {[-1, 1].map((s) => (
            <B key={s} s={[0.015, 0.22, 0.015]} p={[s * 0.09, TORSO.y + 0.2, F + 0.02]} m={mat(DARK)} />
          ))}
        </>
      );
    default:
      return null;
  }
}

function WaistGear({ gear }: { gear: Gear }) {
  switch (gear.waist) {
    case 'pouch':
      return (
        <>
          <B s={[0.22, 0.13, 0.09]} p={[0.1, BELT_Y - 0.03, F + 0.05]} m={mat(gear.gearColor)} />
          <B s={[0.22, 0.02, 0.1]} p={[0.1, BELT_Y + 0.02, F + 0.05]} m={mat(shadeHex(gear.gearColor, 0.3))} />
        </>
      );
    case 'canteen':
      return (
        <>
          <Cy
            radius={0.08}
            h={0.07}
            p={[-(TORSO.w / 2 + 0.04), BELT_Y - 0.08, 0.02]}
            r={SIDEWAYS}
            m={mat('#4f6a3a', 'stone')}
            seg={10}
          />
          <B s={[0.04, 0.04, 0.04]} p={[-(TORSO.w / 2 + 0.04), BELT_Y, 0.02]} m={mat(DARK)} />
        </>
      );
    default:
      return null;
  }
}

function Blanket() {
  const m = plaid();
  return (
    <>
      <B s={[0.68, 0.66, 0.05]} p={[0, TORSO.y + 0.03, -(F + 0.03)]} m={m} />
      <B s={[0.68, 0.07, TORSO.d + 0.1]} p={[0, TORSO.y + 0.32, 0]} m={m} />
      {/* Front lapels only: side panels would sit inside the swinging arms. */}
      {[-1, 1].map((s) => (
        <B key={s} s={[0.12, 0.52, 0.04]} p={[s * 0.2, TORSO.y + 0.05, F + 0.03]} m={m} />
      ))}
    </>
  );
}

export function BodyGear({ gear }: { gear: Gear }) {
  return (
    <>
      <BackGear gear={gear} />
      <NeckGear gear={gear} />
      <WaistGear gear={gear} />
      {gear.shoulders === 'blanket' && <Blanket />}
    </>
  );
}

// ---- right hand --------------------------------------------------------------------------------
/**
 * Item in the right arm group. `upright` receives a group kept level by the Character (counter-rotated
 * against the arm), for things that hang or stand: mugs, a lantern.
 */
export function HandGear({ gear, upright }: { gear: Gear; upright: Ref<Group> }) {
  const level = (children: ReactNode) => (
    <group ref={upright} position-y={HAND_Y}>
      {children}
    </group>
  );
  switch (gear.hand) {
    case 'mug': {
      const m = mat('#e8eef2', 'stone');
      return level(
        <>
          <Cy radius={0.06} h={0.12} p={[0, -0.01, 0.1]} m={m} />
          <Cy radius={0.062} h={0.015} p={[0, 0.05, 0.1]} m={mat('#2a4a6a')} />
          <B s={[0.02, 0.07, 0.045]} p={[0.07, -0.01, 0.1]} m={m} />
        </>,
      );
    }
    case 'thermos':
      return level(
        <>
          <Cy radius={0.05} h={0.26} p={[0, 0.02, 0.06]} m={mat(METAL, 'stone')} />
          <Cy radius={0.055} h={0.06} p={[0, 0.17, 0.06]} m={mat('#c8442f')} />
        </>,
      );
    case 'map':
      return level(<B s={[0.32, 0.23, 0.01]} p={[-0.1, 0.06, 0.14]} r={[-0.5, 0, 0]} m={mapPaper()} />);
    case 'notebook':
      return level(
        <>
          <B s={[0.16, 0.22, 0.03]} p={[0, 0.05, 0.1]} r={[-0.3, 0, 0]} m={mat(gear.gearColor)} />
          <B s={[0.15, 0.21, 0.005]} p={[0, 0.05, 0.12]} r={[-0.3, 0, 0]} m={mat('#f4ead2', 'skin')} />
        </>,
      );
    case 'lantern':
      return level(
        <>
          <B s={[0.02, 0.06, 0.02]} p={[0, -0.03, 0]} m={mat(DARK)} />
          <B s={[0.14, 0.03, 0.14]} p={[0, -0.07, 0]} m={mat('#3a3a3a', 'stone')} />
          <B s={[0.11, 0.13, 0.11]} p={[0, -0.15, 0]} m={glow('#ffc46a')} />
          <B s={[0.14, 0.03, 0.14]} p={[0, -0.23, 0]} m={mat('#3a3a3a', 'stone')} />
          <sprite material={lanternGlow} position={[0, -0.15, 0]} scale={[0.8, 0.8, 1]} />
        </>,
      );
    case 'flashlight':
      // Along the arm: with the arm raised forward it points ahead and slightly down.
      return (
        <>
          <Cy radius={0.03} h={0.2} p={[0, HAND_Y - 0.06, 0]} m={mat('#3a3a3a', 'stone')} />
          <Cy radius={0.04} h={0.04} p={[0, HAND_Y - 0.16, 0]} m={mat('#3a3a3a', 'stone')} />
          <Cy radius={0.032} h={0.01} p={[0, HAND_Y - 0.185, 0]} m={glow('#fff6c8')} />
          <sprite material={lampGlow} position={[0, HAND_Y - 0.25, 0]} scale={[0.5, 0.5, 1]} />
        </>
      );
    case 'marshmallow':
      // The stick rises from the hand towards whatever is in front (the fire, when seated).
      return (
        <group position-y={HAND_Y + 0.03}>
          <Cy radius={0.012} h={1.0} p={[0, -0.26, 0.43]} r={[2.12, 0, 0]} m={mat('#7a5a34', 'bark')} seg={5} />
          <B s={[0.07, 0.07, 0.07]} p={[0, -0.53, 0.87]} m={mat('#f4ead2', 'skin')} />
          <B s={[0.05, 0.02, 0.05]} p={[0, -0.5, 0.89]} m={mat('#c08a4a')} />
        </group>
      );
    default:
      return null;
  }
}
