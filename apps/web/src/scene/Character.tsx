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
import { BeerBottleMesh, LogMesh, MarshmallowStickMesh } from './HeldModels';
import { roastPhase } from './marshmallow';
import type { RoastView } from '../state/room';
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

/**
 * Right arm held with a bent elbow (beer only): shoulder rotation.x (pitch) / rotation.z (roll, negative swings the
 * hand in toward the body's centre line), elbow bend (forearm forward of the upper arm), and the bottle's wrist
 * rotation.x / rotation.z inside the forearm.
 */
export type ArmPose = { shoulderPitch: number; shoulderRoll: number; elbowBend: number; wristPitch: number; wristRoll: number };

/** At rest: upper arm a little forward, forearm level and pointing forward, the bottle upright in the fist. */
const BEER_REST: ArmPose = { shoulderPitch: -0.3, shoulderRoll: 0, elbowBend: Math.PI / 2 - 0.3, wristPitch: Math.PI / 2, wristRoll: 0 };
/**
 * Peak of a sip: the upper arm comes up and in, the elbow bends more, and the bottle tips base-up with its cap at the
 * mouth (solved numerically against the mouth point; pinned by character-pose.test.ts). Arms and head share the
 * seated offset, so the same pose works seated.
 */
const BEER_SIP: ArmPose = { shoulderPitch: -1.1, shoulderRoll: -0.6, elbowBend: 1.4, wristPitch: 0, wristRoll: 0.9 };

/** The beer arm `sip` (0..1) of the way from rest to the peak of a sip. */
export const beerArmPose = (sip: number): ArmPose => {
  const at = (k: keyof ArmPose) => BEER_REST[k] + (BEER_SIP[k] - BEER_REST[k]) * sip;
  return { shoulderPitch: at('shoulderPitch'), shoulderRoll: at('shoulderRoll'), elbowBend: at('elbowBend'), wristPitch: at('wristPitch'), wristRoll: at('wristRoll') };
};

/** Marshmallow stick: shoulder pitch and the stick's pitch in the fist (its +Z axis), at roast progress 0..1. */
export type StickPose = { shoulderPitch: number; wristPitch: number };
/** At rest the stick points forward and a little up... */
const STICK_REST: StickPose = { shoulderPitch: -0.5, wristPitch: 0.2 };
/** ...mid-roast the arm reaches forward and the stick dips down into the fire. */
const STICK_ROAST: StickPose = { shoulderPitch: -1.2, wristPitch: 1.65 };

export const stickArmPose = (roast: number): StickPose => ({
  shoulderPitch: STICK_REST.shoulderPitch + (STICK_ROAST.shoulderPitch - STICK_REST.shoulderPitch) * roast,
  wristPitch: STICK_REST.wristPitch + (STICK_ROAST.wristPitch - STICK_REST.wristPitch) * roast,
});

/**
 * Right arm pitch: pin raised (~60 deg), beer/log/stick held out front (beer rises to the face on a sip, the stick
 * reaches for the fire on a roast), else rest/swing.
 */
export const rightArmPitch = (held: Held, seated: boolean, swing: number, sip = 0, roast = 0): number => {
  if (held === 'pin') return -1.05;
  if (held === 'beer') return beerArmPose(sip).shoulderPitch;
  if (held === 'stick') return stickArmPose(roast).shoulderPitch;
  if (held === 'log') return -0.4;
  return seated ? -0.35 : swing;
};

/** BeerBottleMesh height at the third-person scale (base to cap). */
const BEER_SCALE = 0.9;
export const BEER_BOTTLE_LEN = 0.342 * BEER_SCALE;
/** The fist grips the bottle round the middle of its body, not by the base... */
const BEER_GRIP = 0.1;
/** ...just past the knuckles (the bottle's radius), so the fist does not swallow it. */
const BEER_REACH = ARM.fore + ARM.hand + 0.05;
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
  /** Their marshmallow stick (drives its colour, flames and the roasting move). */
  roast?: RoastView;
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
  roast,
  showName = true,
  pose,
  gearSeed = null,
  gear: fixedGear,
  ...groupProps
}: CharacterProps) {
  const head = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const elbowR = useRef<Group>(null);
  const beerRef = useRef<Group>(null);
  const stickRef = useRef<Group>(null);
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
    const sip = held === 'beer' ? sipPhase(sipAt, performance.now()) : 0;
    if (armL.current && armR.current) {
      armL.current.rotation.x = seated ? -0.35 : -swing;
      const roasting = held === 'stick' ? roastPhase(roast?.animAt ?? null, performance.now()) : 0;
      armR.current.rotation.x = rightArmPitch(held, seated, swing, sip, roasting);
      if (stickRef.current) stickRef.current.rotation.x = stickArmPose(roasting).wristPitch;
      // Only the beer bends the elbow; every other pose keeps the straight arm (roll and bend reset to 0).
      const beer = held === 'beer' ? beerArmPose(sip) : null;
      armR.current.rotation.z = beer?.shoulderRoll ?? 0;
      if (elbowR.current) elbowR.current.rotation.x = beer ? -beer.elbowBend : 0;
      if (beerRef.current && beer) beerRef.current.rotation.set(beer.wristPitch, 0, beer.wristRoll);
    }
    if (head.current) {
      // A sip straightens the head so the bottle (aimed at the body-forward mouth) meets the face.
      head.current.rotation.y = p.headYaw * (1 - sip);
      head.current.rotation.x = -p.headPitch * (1 - sip);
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
            {/* Elbow joint: the forearm, hand and held item pivot at the end of the upper arm. */}
            <group ref={side > 0 ? elbowR : undefined} name={side > 0 ? 'elbowR' : 'elbowL'} position-y={-ARM.upper}>
              <mesh name="armFore" geometry={geo.armFore} material={look.armFore} position-y={-ARM.fore / 2} />
              <mesh name="hand" geometry={geo.hand} material={skin} position-y={-ARM.fore - ARM.hand / 2} />
              {held === 'pin' && side > 0 && (
                // Pin in the fist, tip forward: rotate the -Y pin axis onto +Z of the arm.
                <group name="held-pin" position={[0, -ARM.fore - ARM.hand / 2, ARM.w / 2]} rotation-x={-Math.PI / 2}>
                  <PinMesh scale={1.4} />
                </group>
              )}
              {held === 'beer' && side > 0 && (
                <group
                  ref={beerRef}
                  name="held-beer"
                  position-y={-BEER_REACH}
                  rotation={[beerArmPose(0).wristPitch, 0, beerArmPose(0).wristRoll]}
                >
                  <group name="held-beer-bottle" position-y={-BEER_GRIP}>
                    <BeerBottleMesh scale={BEER_SCALE} />
                  </group>
                </group>
              )}
              {held === 'stick' && side > 0 && (
                <group
                  ref={stickRef}
                  name="held-stick"
                  position={[0, -ARM.fore - ARM.hand / 2, ARM.w / 2]}
                  rotation-x={stickArmPose(0).wristPitch}
                >
                  <MarshmallowStickMesh level={roast?.level ?? 0} burning={roast?.level === 3} />
                </group>
              )}
              {held === 'log' && side > 0 && (
                <group name="held-log" position={[0, -ARM.fore - ARM.hand / 2, ARM.w / 2 + 0.1]} rotation-x={LOG_WRIST_PITCH}>
                  <LogMesh scale={0.4} />
                </group>
              )}
            </group>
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
