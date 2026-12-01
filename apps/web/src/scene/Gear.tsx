import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  SRGBColorSpace,
  type Material,
} from 'three';
import { HAIR_HEX, HEAD, LEG, TORSO } from './body';
import { glowSpriteMaterial } from './Campfire';
import type { Gear } from './gearMix';
import { makePixelTexture, shadeHex, type PixelKind } from './textures';

/*
 * Accessory meshes in the Character's frames (metres, facing +Z):
 * - head parts: head group, origin at the neck, the head cube spans y 0..HEAD;
 * - body parts: body group, origin at the feet; torso centre y 1.0, front face z +0.13, back −0.13;
 * Fitted against the dev gallery (/dev/gear), standing and seated (thighs horizontal, top at y 0.82): items clear
 * the body, the hood and each other, except deliberate layering (wraps and strap tops under a scarf or the blanket,
 * hats over the hair) and thin straps crossing each other by about a centimetre. Walking arm swing isn't fitted.
 */
const F = TORSO.d / 2;
const BELT_Y = TORSO.y - TORSO.h / 2 + 0.035;
/** Front straps sit just proud of the jacket zipper / sweater band / vest strip (they stick out 0.01–0.02). */
const STRAP_Z = F + 0.021;
/** Shoulder straps end above the hoodie pocket, the seated thighs and the seated belly pouch. */
const STRAP_BOTTOM = 0.97;
const STRAP_TOP = TORSO.y + TORSO.h / 2 - 0.02;
/** Backpacks hang this much lower than the torso, so their tops clear the hood and the scarf. */
const PACK_DROP = 0.1;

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
const lampGlow = glowSpriteMaterial('#fff1c8', 0.55);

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
  // Bands that go round the head (beanie, cap, headlamp, bandana) are H + 0.1 wide: they cover the side hair
  // and the fringe (out to H/2 + 0.045) instead of the hair poking through them.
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
            <B s={[H + 0.1, 0.22, H + 0.1]} p={[0, H - 0.01, 0]} m={mat(c)} />
            <B s={[H + 0.12, 0.08, H + 0.12]} p={[0, H - 0.1, 0]} m={mat(shadeHex(c, 0.3))} />
            <B s={[0.14, 0.14, 0.14]} p={[0, H + 0.17, 0]} m={mat('#efe9dc')} />
          </>
        );
      case 'cap':
        return (
          <>
            <B s={[H + 0.1, 0.13, H + 0.1]} p={[0, H, 0]} m={mat(c)} />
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
            <B s={[H + 0.1, 0.05, H + 0.1]} p={[0, H - 0.02, 0]} m={mat(DARK)} />
            <B s={[0.12, 0.08, 0.05]} p={[0, H - 0.02, H / 2 + 0.08]} m={mat('#3a3a3a')} />
            <B s={[0.07, 0.05, 0.01]} p={[0, H - 0.02, H / 2 + 0.11]} m={glow('#fff6c8')} />
            <sprite material={lampGlow} position={[0, H - 0.02, H / 2 + 0.15]} scale={[0.45, 0.45, 1]} />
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
            <B s={[H + 0.1, 0.12, H + 0.1]} p={[0, H + 0.005, 0]} m={mat(c)} />
            <B s={[0.1, 0.1, 0.08]} p={[0, H - 0.05, -(H / 2 + 0.08)]} m={mat(c)} />
            <B s={[0.06, 0.16, 0.02]} p={[0.03, H - 0.16, -(H / 2 + 0.07)]} m={mat(c)} />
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
      <group name="hair">
        <Hair fringe={!covered} cap={topless} />
      </group>
      <group name="gear:hat">{hat}</group>
      {gear.face === 'glasses' && (
        <group name="gear:face">
          <Glasses />
        </group>
      )}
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
function Straps({ x, w }: { x: number; w: number }) {
  const h = STRAP_TOP - STRAP_BOTTOM;
  return (
    <>
      {[-1, 1].map((s) => (
        <B key={s} s={[w, h, 0.02]} p={[s * x, STRAP_BOTTOM + h / 2, STRAP_Z]} m={mat(DARK)} />
      ))}
    </>
  );
}

const PACK_Y = TORSO.y + 0.02 - PACK_DROP;

/** Pack fronts sit 1 cm off the back so the sweater's band (1 cm proud of the torso) doesn't go into them. */
const PACK_Z = -(F + 0.12);

function BigPack({ color }: { color: string }) {
  const pz = PACK_Z;
  return (
    <>
      <B s={[0.42, 0.56, 0.22]} p={[0, PACK_Y, pz]} m={mat(color)} />
      <B s={[0.3, 0.18, 0.05]} p={[0, PACK_Y - 0.14, pz - 0.13]} m={mat(shadeHex(color, 0.25))} />
      <B s={[0.44, 0.06, 0.22]} p={[0, PACK_Y + 0.24, pz]} m={mat(shadeHex(color, 0.25))} />
      <Straps x={0.13} w={0.06} />
    </>
  );
}

function BackGear({ gear }: { gear: Gear }) {
  const c = gear.gearColor;
  const pz = PACK_Z;
  switch (gear.back) {
    case 'hiking':
      return (
        <>
          <BigPack color={c} />
          {/* Sleeping mat on top, at the back edge: clears the back of the head and the hood. */}
          <Cy radius={0.1} h={0.52} p={[0, PACK_Y + 0.38, -(F + 0.23)]} r={[0, 0, Math.PI / 2]} m={mat('#2f6fa3')} />
        </>
      );
    case 'expedition':
      return (
        <>
          <BigPack color={c} />
          {/* Mat under the pack, towards its back: seated, it stays behind the log. */}
          <Cy radius={0.08} h={0.62} p={[0, PACK_Y - 0.34, pz - 0.06]} r={[0, 0, Math.PI / 2]} m={mat('#e6c235')} />
          <Cy radius={0.09} h={0.11} p={[0.27, PACK_Y - 0.12, pz]} m={mat(METAL, 'stone')} seg={10} />
          <B s={[0.12, 0.02, 0.02]} p={[0.27, PACK_Y - 0.05, pz]} m={mat('#3a3a3a')} />
        </>
      );
    case 'day': {
      const dz = -(F + 0.085);
      return (
        <>
          <B s={[0.36, 0.4, 0.15]} p={[0, TORSO.y, dz]} m={mat(c)} />
          <B s={[0.26, 0.14, 0.04]} p={[0, TORSO.y - 0.11, dz - 0.09]} m={mat(shadeHex(c, 0.3))} />
          <Straps x={0.12} w={0.05} />
        </>
      );
    }
    case 'guitar': {
      const m = mat('#2b2b2b');
      return (
        <>
          {/* Upright against the back (no lean), rolled 0.55 rad and shifted left so the neck passes beside the head
              and hair (outer edge ±0.295, ≥ 4.7 cm clear) instead of through them; the body's top stays under the hood
              and a scarf (y < 1.205). Its front is 3.5 cm off the back so that, seated, its bottom edge clears the log. */}
          <group position={[-0.12, TORSO.y - 0.06, -(F + 0.085)]} rotation-z={0.55}>
            <B s={[0.42, 0.34, 0.1]} p={[0, -0.22, 0]} m={m} />
            <B s={[0.33, 0.26, 0.1]} p={[0, 0.06, 0]} m={m} />
            <B s={[0.08, 0.55, 0.06]} p={[0, 0.45, 0]} m={m} />
            <B s={[0.11, 0.13, 0.06]} p={[0, 0.78, 0]} m={m} />
          </group>
          {/* Strap from the right shoulder (0.21, 1.275) to the left hip (−0.22, 0.92): under the chin, above a seated
              belly pouch and the seated thighs, inside the seated forearms, over the zipper / vest strip. */}
          <B s={[0.05, 0.558, 0.02]} p={[-0.005, 1.0975, F + 0.031]} r={[0, 0, -0.88]} m={mat('#7a5a34')} />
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
        <group position={[0, TORSO.y, -(F + 0.11)]}>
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
              {/* Front ropes: group-local z, so they land on the chest (STRAP_Z), not inside the torso. */}
              <B
                s={[0.05, STRAP_TOP - STRAP_BOTTOM, 0.02]}
                p={[s * 0.13, (STRAP_TOP + STRAP_BOTTOM) / 2 - TORSO.y, STRAP_Z + F + 0.11]}
                m={rope}
              />
            </group>
          ))}
        </group>
      );
    }
    default:
      return null;
  }
}

/** Neck strap of binoculars / camera: inside the backpack straps, outside the vest strip and the zipper. */
const NECK_STRAP_X = 0.08;
/** Back of a neck wrap: over the hoodie's hood (back face −0.25) when there is one. */
const wrapBack = (hood: boolean, d: number) => (hood ? F + 0.13 : d / 2);

/** A box spanning z from −back to +front (neck wraps reach further back over a hood). */
function Wrap({ w, h, y, front, back, m }: { w: number; h: number; y: number; front: number; back: number; m: Material }) {
  return <B s={[w, h, front + back]} p={[0, y, (front - back) / 2]} m={m} />;
}

function NeckGear({ gear, hood }: { gear: Gear; hood: boolean }) {
  switch (gear.neck) {
    case 'scarf': {
      const m = mat('#c8442f');
      const d = TORSO.d + 0.07;
      return (
        <>
          <Wrap w={TORSO.w * 0.72} h={0.09} y={TORSO.y + 0.27} front={d / 2} back={wrapBack(hood, d)} m={m} />
          {/* Tail hangs in front of the ring: clear of the blanket lapels and over a guitar strap. */}
          <B s={[0.09, 0.22, 0.03]} p={[0.06, TORSO.y + 0.14, F + 0.057]} m={m} />
        </>
      );
    }
    case 'kerchief': {
      const m = mat(gear.hatColor === '#d64545' ? '#3d6fd1' : '#c8442f');
      const d = TORSO.d + 0.04;
      return (
        <>
          <Wrap w={TORSO.w * 0.6} h={0.06} y={TORSO.y + 0.28} front={d / 2} back={wrapBack(hood, d)} m={m} />
          <B s={[0.14, 0.14, 0.02]} p={[0, TORSO.y + 0.2, F + 0.052]} r={[0, 0, Math.PI / 4]} m={m} />
        </>
      );
    }
    case 'binoculars': {
      const m = mat(DARK, 'stone');
      return (
        <>
          {[-1, 1].map((s) => (
            <group key={s}>
              <Cy radius={0.045} h={0.13} p={[s * 0.055, TORSO.y + 0.08, F + 0.107]} r={[Math.PI / 2, 0, 0]} m={m} />
              <B s={[0.015, 0.22, 0.015]} p={[s * NECK_STRAP_X, TORSO.y + 0.2, F + 0.02]} m={m} />
            </group>
          ))}
        </>
      );
    }
    case 'camera':
      return (
        <>
          <B s={[0.2, 0.12, 0.07]} p={[0, TORSO.y + 0.06, F + 0.077]} m={mat(DARK)} />
          {/* lens barrel and glass, facing forward */}
          <Cy radius={0.045} h={0.06} p={[0, TORSO.y + 0.05, F + 0.132]} r={FORWARD} m={mat('#3a3a3a', 'stone')} seg={10} />
          <Cy radius={0.03} h={0.005} p={[0, TORSO.y + 0.05, F + 0.165]} r={FORWARD} m={glow('#5a7ab8')} seg={10} />
          {[-1, 1].map((s) => (
            <B key={s} s={[0.015, 0.22, 0.015]} p={[s * NECK_STRAP_X, TORSO.y + 0.2, F + 0.02]} m={mat(DARK)} />
          ))}
        </>
      );
    default:
      return null;
  }
}

/** Seated, the thighs lie horizontally up to y 0.82 (in the body frame) in front of the hips. */
const SEATED_LAP_TOP = LEG.hipY + LEG.w / 2;

function WaistGear({ gear, seated }: { gear: Gear; seated: boolean }) {
  switch (gear.waist) {
    case 'pouch': {
      // Standing: on the belt, right of the zipper. Seated: moved up onto the belly, centred between the blanket
      // lapels, so the horizontal thighs don't pass through it.
      const [x, y] = seated ? [0, SEATED_LAP_TOP + 0.075] : [0.1, BELT_Y - 0.03];
      return (
        <>
          <B s={[0.22, 0.13, 0.09]} p={[x, y, F + 0.065]} m={mat(gear.gearColor)} />
          <B s={[0.22, 0.02, 0.1]} p={[x, y + 0.05, F + 0.065]} m={mat(shadeHex(gear.gearColor, 0.3))} />
        </>
      );
    }
    case 'canteen': {
      // Standing: hangs below the hand (bottom y 0.70). Seated the arms reach forward, and lower it would sink
      // into the log, so it keeps the belt height.
      const y = seated ? BELT_Y - 0.08 : BELT_Y - 0.145;
      return (
        <>
          <Cy
            radius={0.08}
            h={0.07}
            p={[-(TORSO.w / 2 + 0.04), y, 0.02]}
            r={SIDEWAYS}
            m={mat('#4f6a3a', 'stone')}
            seg={10}
          />
          <B s={[0.04, 0.04, 0.04]} p={[-(TORSO.w / 2 + 0.04), y + 0.08, 0.02]} m={mat(DARK)} />
        </>
      );
    }
    default:
      return null;
  }
}

function Blanket() {
  const m = plaid();
  return (
    <>
      <B s={[0.68, 0.66, 0.05]} p={[0, TORSO.y + 0.03, -(F + 0.03)]} m={m} />
      <B s={[0.68, 0.07, TORSO.d + 0.1]} p={[0, TORSO.y + 0.335, 0]} m={m} />
      {/* Front lapels only: side panels would sit inside the swinging arms. They stay inside the arms' reach
          (x < 0.25), over the hoodie pocket and above the seated thighs. */}
      {[-1, 1].map((s) => (
        <B key={s} s={[0.12, 0.46, 0.04]} p={[s * 0.185, TORSO.y + 0.08, F + 0.04]} m={m} />
      ))}
    </>
  );
}

/** Groups are named `gear:<slot>` so the dev gallery can tell accessories from the body. */
/** `hood`: whether the body shows a hoodie hood (Character decides; it is tucked away under a blanket). */
export function BodyGear({ gear, seated, hood }: { gear: Gear; seated: boolean; hood: boolean }) {
  return (
    <>
      <group name="gear:back">
        <BackGear gear={gear} />
      </group>
      <group name="gear:neck">
        <NeckGear gear={gear} hood={hood} />
      </group>
      <group name="gear:waist">
        <WaistGear gear={gear} seated={seated} />
      </group>
      {gear.shoulders === 'blanket' && (
        <group name="gear:blanket">
          <Blanket />
        </group>
      )}
    </>
  );
}
