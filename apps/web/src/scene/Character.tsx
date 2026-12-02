import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, type ThreeElements } from '@react-three/fiber';
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  LinearFilter,
  MeshLambertMaterial,
  SRGBColorSpace,
  TextureLoader,
  type Group,
  type Material,
  type Texture,
} from 'three';
import { PALETTE, SIP_ANIM_MS, type ColorId, type Held, type Outfit } from '@campfire/shared';
import { makeNameTexture, makePixelTexture, nameFontReady, shadeHex, type PixelKind } from './textures';
import { markerSkin } from './faceSkin';
import { ARM, HAIR_HEX, HEAD, LEG, NECK_Y, SKIN_HEX, TORSO } from './body';
import { BodyGear, HeadGear } from './Gear';
import { PinMesh } from './Pin';
import { BeerBottleMesh, LogMesh } from './HeldModels';
import { gearFor, HAT_HEIGHT, NO_GEAR, type Gear } from './gearMix';

const SHIRT_HEX = '#ece6d6';
const SECONDARY_SHADE = 0.25;
// Seated: thighs lie on the log top (LOG_TOP 0.26 + half a leg), shins hang down from the knee.
const SEAT_DROP = 0.32;
const SWING = Math.PI / 6;
const STEP_RATE = 8;

/** 0..1..0 over SIP_ANIM_MS after a sip started at `sipAt` (performance.now clock); 0 outside the window. */
export const sipPhase = (sipAt: number | undefined, now: number): number => {
  if (sipAt === undefined) return 0;
  const t = (now - sipAt) / SIP_ANIM_MS;
  return t < 0 || t > 1 ? 0 : Math.sin(t * Math.PI);
};

/** Arm pitch at the peak of a sip: the hand at the mouth (−2.6 put the bottle beside the top of the head). */
const SIP_ARM_PITCH = -2.15;

/** Right arm pitch: pin raised (~60 deg), beer/log held out front (beer rises to the face on a sip), else rest/swing. */
export const rightArmPitch = (held: Held, seated: boolean, swing: number, sip = 0): number => {
  if (held === 'pin') return -1.05;
  if (held === 'beer') return -0.6 + (SIP_ARM_PITCH + 0.6) * sip;
  if (held === 'log') return -0.4;
  return seated ? -0.35 : swing;
};

/**
 * Wrist rotation.x of the bottle (its +Y axis is the neck) inside the arm: upright at rest (wrist + arm = 0), and at
 * the peak of a sip tipped 0.9 rad from vertical toward the face (wrist + arm = 0.9).
 */
export const bottleWristPitch = (sip: number): number => 0.6 + (0.9 - SIP_ARM_PITCH - 0.6) * sip;
/** The log lies along Z; this cancels the -0.4 arm pitch so it stays horizontal. */
export const LOG_WRIST_PITCH = 0.4;

const FRONT_Z = TORSO.d / 2 + 0.01;

// Geometries are shared by every character instance.
const geo = {
  head: new BoxGeometry(HEAD, HEAD, HEAD),
  torso: new BoxGeometry(TORSO.w, TORSO.h, TORSO.d),
  legSeg: new BoxGeometry(LEG.w, LEG.seg, LEG.w),
  armUpper: new BoxGeometry(ARM.w, ARM.upper, ARM.w),
  armFore: new BoxGeometry(ARM.w, ARM.fore, ARM.w),
  hand: new BoxGeometry(ARM.w, ARM.hand, ARM.w),
  hood: new BoxGeometry(0.42, 0.22, 0.12),
  pocket: new BoxGeometry(0.3, 0.1, 0.02),
  band: new BoxGeometry(TORSO.w + 0.02, 0.08, TORSO.d + 0.02),
  zipper: new BoxGeometry(0.04, TORSO.h, 0.02),
  shirtStrip: new BoxGeometry(0.14, TORSO.h, 0.02),
};

// Materials are cached by texture kind + colour and shared across instances.
const materials = new Map<string, MeshLambertMaterial>();
function lambert(kind: PixelKind, hex: string): MeshLambertMaterial {
  const key = `${kind}|${hex}`;
  let m = materials.get(key);
  if (!m) {
    m = new MeshLambertMaterial({ map: makePixelTexture(kind, hex) });
    materials.set(key, m);
  }
  return m;
}

const colorHex = (id: ColorId): string => PALETTE.find((c) => c.id === id)?.hex ?? '#888888';

// Face images may be transparent: flatten them onto skin so the face box stays opaque.
// Preset faces also give the body its skin tone (their bottom-left marker pixel).
type FaceLook = { texture: Texture | null; skinHex: string };
const NO_FACE: FaceLook = { texture: null, skinHex: SKIN_HEX };

function onSkin(raw: Texture, url: string): FaceLook {
  const img = raw.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { texture: raw, skinHex: SKIN_HEX };
  ctx.fillStyle = SKIN_HEX;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  const skinHex = markerSkin(url, () => {
    try {
      const d = ctx.getImageData(0, canvas.height - 1, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    } catch {
      return null;
    }
  });
  raw.dispose();
  return { texture: new CanvasTexture(canvas), skinHex };
}

function useFaceTexture(url: string | null): FaceLook {
  const [look, setLook] = useState<FaceLook>(NO_FACE);
  useEffect(() => {
    setLook(NO_FACE);
    if (!url) return;
    let cancelled = false;
    let loaded: Texture | null = null;
    new TextureLoader().load(url, (raw) => {
      const { texture: t, skinHex } = onSkin(raw, url);
      if (!t) return;
      if (cancelled) {
        t.dispose();
        return;
      }
      t.minFilter = LinearFilter;
      t.magFilter = LinearFilter;
      t.generateMipmaps = false;
      t.colorSpace = SRGBColorSpace;
      t.needsUpdate = true;
      loaded = t;
      setLook({ texture: t, skinHex });
    });
    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [url]);
  return look;
}

// Canvas text does not wait for web fonts: rebuild the name plate once the font has loaded.
function useNameFontLoaded(): boolean {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    void nameFontReady().then(() => {
      if (alive) setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return loaded;
}

/** Per-frame pose fed through a ref (remote players), so animation needs no React re-render. */
export type CharacterPose = { headYaw: number; headPitch: number; walking: boolean };

export type CharacterProps = Omit<ThreeElements['group'], 'children'> & {
  outfit: Outfit;
  avatarUrl: string | null;
  name?: string;
  /** Head yaw relative to the body, radians (positive = turn left). */
  headYaw?: number;
  /** Head pitch, radians (positive = look up). */
  headPitch?: number;
  walking?: boolean;
  seated?: boolean;
  /** Seated: seat height above a log's top (the chair sits higher). */
  seatLift?: number;
  /** What the right hand holds. */
  held?: Held;
  /** performance.now() of the last sip (drives the drinking animation). */
  sipAt?: number;
  showName?: boolean;
  /** When given, overrides headYaw / headPitch / walking every frame. */
  pose?: MutableRefObject<CharacterPose>;
  /** Seed of the random accessory mix (see gearSeedOf); no accessories without it. */
  gearSeed?: string | null;
  /** A fixed accessory mix that overrides gearSeed (dev gallery). */
  gear?: Gear;
};

export function Character({
  outfit,
  avatarUrl,
  name,
  headYaw = 0,
  headPitch = 0,
  walking = false,
  seated = false,
  seatLift = 0,
  held = null,
  sipAt,
  showName = true,
  pose,
  gearSeed = null,
  gear: fixedGear,
  ...groupProps
}: CharacterProps) {
  const head = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const beerRef = useRef<Group>(null);
  const legL = useRef<Group>(null);
  const legR = useRef<Group>(null);
  const kneeL = useRef<Group>(null);
  const kneeR = useRef<Group>(null);
  const anim = useRef({ phase: 0, amp: 0 });
  const seededGear = useMemo(() => (gearSeed ? gearFor(gearSeed) : NO_GEAR), [gearSeed]);
  const gear = fixedGear ?? seededGear;
  // Under a blanket the hood is tucked away (it would poke through the blanket's back); neck wraps follow this.
  const hood = outfit.top === 'hoodie' && gear.shoulders !== 'blanket';

  const { texture: faceTexture, skinHex } = useFaceTexture(avatarUrl);
  const skin = lambert('skin', skinHex);
  const hair = lambert('hair', HAIR_HEX);

  const look = useMemo(() => {
    const topHex = colorHex(outfit.topColor);
    const bottomHex = colorHex(outfit.bottomColor);
    const top = lambert('cloth', topHex);
    const bottom = lambert(outfit.bottom === 'jeans' ? 'denim' : 'cloth', bottomHex);
    const sleeveless = outfit.top === 'vest';
    const longSleeves = outfit.top !== 'tshirt' && !sleeveless;
    return {
      top,
      secondary: lambert('cloth', shadeHex(topHex, SECONDARY_SHADE)),
      shirt: lambert('cloth', SHIRT_HEX),
      bottom,
      shin: outfit.bottom === 'shorts' ? skin : bottom,
      armUpper: sleeveless ? skin : top,
      armFore: longSleeves ? top : skin,
    };
  }, [outfit.top, outfit.topColor, outfit.bottom, outfit.bottomColor, skin]);

  const face = useMemo(
    () =>
      faceTexture
        ? new MeshLambertMaterial({
            map: faceTexture,
            // A little self-illumination keeps faces readable in the dark scene.
            emissive: new Color('#ffffff'),
            emissiveMap: faceTexture,
            emissiveIntensity: 0.3,
          })
        : null,
    [faceTexture],
  );
  useEffect(() => () => face?.dispose(), [face]);

  // BoxGeometry face order: +X, -X, +Y, -Y, +Z (front), -Z.
  const headMaterials = useMemo<Material[]>(() => [hair, hair, hair, skin, face ?? skin, hair], [hair, skin, face]);

  const fontLoaded = useNameFontLoaded();
  const plate = useMemo(
    () => (showName && name ? makeNameTexture(name) : null),
    // fontLoaded is a rebuild trigger only.
    [showName, name, fontLoaded],
  );
  useEffect(() => () => plate?.texture.dispose(), [plate]);

  useFrame((_, delta) => {
    const p = pose?.current ?? { headYaw, headPitch, walking };
    const a = anim.current;
    a.amp += ((p.walking && !seated ? 1 : 0) - a.amp) * Math.min(1, delta * 10);
    if (a.amp > 0.001) a.phase += delta * STEP_RATE;
    const swing = Math.sin(a.phase) * SWING * a.amp;
    if (legL.current && legR.current) {
      legL.current.rotation.x = seated ? -Math.PI / 2 : swing;
      legR.current.rotation.x = seated ? -Math.PI / 2 : -swing;
    }
    if (kneeL.current && kneeR.current) {
      kneeL.current.rotation.x = seated ? Math.PI / 2 : 0;
      kneeR.current.rotation.x = seated ? Math.PI / 2 : 0;
    }
    if (armL.current && armR.current) {
      armL.current.rotation.x = seated ? -0.35 : -swing;
      const sip = sipPhase(sipAt, performance.now());
      armR.current.rotation.x = rightArmPitch(held, seated, swing, sip);
      if (beerRef.current) beerRef.current.rotation.x = bottleWristPitch(sip);
    }
    if (head.current) {
      head.current.rotation.y = p.headYaw;
      head.current.rotation.x = -p.headPitch;
    }
  });

  return (
    <group {...groupProps}>
      <group position-y={seated ? -SEAT_DROP + seatLift : 0}>
        {([-1, 1] as const).map((side) => (
          <group key={`leg${side}`} ref={side < 0 ? legL : legR} position={[side * LEG.x, LEG.hipY, 0]}>
            <mesh name="thigh" geometry={geo.legSeg} material={look.bottom} position-y={-LEG.seg / 2} />
            <group ref={side < 0 ? kneeL : kneeR} position-y={-LEG.seg}>
              <mesh name="shin" geometry={geo.legSeg} material={look.shin} position-y={-LEG.seg / 2} />
            </group>
          </group>
        ))}

        <mesh name="torso" geometry={geo.torso} material={look.top} position-y={TORSO.y} />
        {outfit.top === 'hoodie' && (
          <>
            {hood && (
              <mesh name="hood" geometry={geo.hood} material={look.top} position={[0, NECK_Y + 0.02, -(TORSO.d / 2 + 0.06)]} />
            )}
            <mesh name="pocket" geometry={geo.pocket} material={look.secondary} position={[0, 0.85, FRONT_Z]} />
          </>
        )}
        {outfit.top === 'sweater' && <mesh name="band" geometry={geo.band} material={look.secondary} position-y={1.1} />}
        {outfit.top === 'jacket' && <mesh name="zipper" geometry={geo.zipper} material={look.secondary} position={[0, TORSO.y, FRONT_Z]} />}
        {outfit.top === 'vest' && <mesh name="shirtStrip" geometry={geo.shirtStrip} material={look.shirt} position={[0, TORSO.y, FRONT_Z]} />}

        {([-1, 1] as const).map((side) => (
          <group key={`arm${side}`} ref={side < 0 ? armL : armR} position={[side * ARM.x, ARM.shoulderY, 0]}>
            <mesh name="armUpper" geometry={geo.armUpper} material={look.armUpper} position-y={-ARM.upper / 2} />
            <mesh name="armFore" geometry={geo.armFore} material={look.armFore} position-y={-ARM.upper - ARM.fore / 2} />
            <mesh name="hand" geometry={geo.hand} material={skin} position-y={-ARM.upper - ARM.fore - ARM.hand / 2} />
            {held === 'pin' && side > 0 && (
              // Pin in the fist, tip forward: rotate the -Y pin axis onto +Z of the arm.
              <group name="held-pin" position={[0, -ARM.upper - ARM.fore - ARM.hand / 2, ARM.w / 2]} rotation-x={-Math.PI / 2}>
                <PinMesh scale={1.4} />
              </group>
            )}
            {held === 'beer' && side > 0 && (
              <group ref={beerRef} name="held-beer" position={[0, -ARM.upper - ARM.fore - ARM.hand / 2, ARM.w / 2]} rotation-x={bottleWristPitch(0)}>
                <BeerBottleMesh scale={0.9} />
              </group>
            )}
            {held === 'log' && side > 0 && (
              <group name="held-log" position={[0, -ARM.upper - ARM.fore - ARM.hand / 2, ARM.w / 2 + 0.1]} rotation-x={LOG_WRIST_PITCH}>
                <LogMesh scale={0.4} />
              </group>
            )}
          </group>
        ))}

        <group ref={head} position-y={NECK_Y} rotation-order="YXZ">
          <mesh name="head" geometry={geo.head} material={headMaterials} position-y={HEAD / 2} />
          <HeadGear gear={gear} />
        </group>

        <BodyGear gear={gear} seated={seated} hood={hood} />

        {plate && (
          <sprite position-y={NECK_Y + HEAD + 0.23 + HAT_HEIGHT[gear.hat]} scale={[0.22 * plate.aspect, 0.22, 1]}>
            <spriteMaterial map={plate.texture} transparent depthWrite={false} />
          </sprite>
        )}
      </group>
    </group>
  );
}
