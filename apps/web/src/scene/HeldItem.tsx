import { useEffect, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { useUi } from '../state/ui';
import { useRoom, currentSlots, selectOwnRoast } from '../state/room';
import { heldItemOf } from '../state/slots';
import { PinMesh } from './Pin';
import { BeerBottleMesh, LogMesh, MarshmallowStickMesh, STICK_LEN } from './HeldModels';
import { roastPhase } from './marshmallow';
import { sipPhase } from './Character';

type Vec3 = [number, number, number];

/** BeerBottleMesh height at the first-person scale (base to cap). */
const FP_BOTTLE_SCALE = 1.1;
export const FP_BOTTLE_LEN = 0.342 * FP_BOTTLE_SCALE;
// The group origin is the bottle's cap, so a sip tilts it about the mouth and the neck never sweeps past the eye.
// Rest: low in the lower right like the pin, only the neck and shoulder above the bottom edge.
const REST = { pos: [0.25, -0.15, -0.5], rot: [-0.3, 0.3, 0.2] } as const;
// Sip peak: the cap goes in just under the view at the mouth, the base tips up and away, still below the crosshair.
const SIP = { pos: [0.0, -0.13, -0.15], rot: [1.6, 0, 0.7] } as const;

/**
 * Camera-space cap position and rotation at sip progress `k` (0..1). The tilt leads the rise (sqrt), so the bottle
 * turns its side to the view instead of pointing its cap at the eye on the way up.
 */
export function firstPersonBottlePose(k: number): { pos: Vec3; rot: Vec3 } {
  const kr = Math.sqrt(k);
  const lerp = (a: readonly number[], b: readonly number[], t: number): Vec3 => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Vec3;
  return { pos: lerp(REST.pos, SIP.pos, k), rot: lerp(REST.rot, SIP.rot, kr) };
}

function FirstPersonBottle() {
  const g = useRef<Group>(null);
  useFrame(() => {
    const k = sipPhase(useRoom.getState().sipAt[useRoom.getState().selfId ?? ''], performance.now());
    if (!g.current) return;
    const { pos, rot } = firstPersonBottlePose(k);
    g.current.position.set(...pos);
    g.current.rotation.set(...rot);
  });
  return (
    <group ref={g} name="held-beer-fp" position={[...REST.pos]} rotation={[...REST.rot]}>
      <group position-y={-FP_BOTTLE_LEN}>
        <BeerBottleMesh scale={FP_BOTTLE_SCALE} />
      </group>
    </group>
  );
}

/** The marshmallow stick at the first-person scale (grip to tip). */
const FP_STICK_SCALE = 0.8;
export const FP_STICK_LEN = STICK_LEN * FP_STICK_SCALE;
// Rest: grip in the lower right, the stick pointing forward, up and a little inward, the marshmallows just below
// the crosshair. Roast: the arm goes forward and the tip dips down into the fire.
const STICK_REST = { pos: [0.2, -0.26, -0.35], rot: [0.35, 0.25, 0] } as const;
const STICK_ROAST = { pos: [0.12, -0.3, -0.5], rot: [-0.45, 0.15, 0] } as const;

/** Camera-space grip position and rotation of the stick (pointing along -Z) at roast progress `k` (0..1). */
export function firstPersonStickPose(k: number): { pos: Vec3; rot: Vec3 } {
  const lerp = (a: readonly number[], b: readonly number[]): Vec3 => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * k) as Vec3;
  return { pos: lerp(STICK_REST.pos, STICK_ROAST.pos), rot: lerp(STICK_REST.rot, STICK_ROAST.rot) };
}

function FirstPersonStick() {
  const g = useRef<Group>(null);
  const level = useRoom((s) => selectOwnRoast(s).level);
  useFrame(() => {
    const k = roastPhase(selectOwnRoast(useRoom.getState()).animAt, performance.now());
    if (!g.current) return;
    const { pos, rot } = firstPersonStickPose(k);
    g.current.position.set(...pos);
    g.current.rotation.set(...rot);
  });
  return (
    <group ref={g} name="held-stick-fp" position={[...STICK_REST.pos]} rotation={[...STICK_REST.rot]}>
      {/* The mesh runs along +Z; the view looks down -Z. */}
      <group rotation-y={Math.PI}>
        <MarshmallowStickMesh level={level} burning={level === 3} scale={FP_STICK_SCALE} />
      </group>
    </group>
  );
}

/**
 * First-person view of the item in hand: parented to the camera (view space, lower right, beyond the 0.05 near
 * plane). The camera itself is added to the scene so its children are rendered. Models have no
 * userData.interact, so the crosshair raycast never sees them.
 */
export function HeldItem() {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const heldSlot = useUi((s) => s.heldSlot);
  const held = useRoom((s) => heldItemOf(heldSlot, currentSlots(s)));

  useEffect(() => {
    scene.add(camera);
    return () => {
      scene.remove(camera);
    };
  }, [scene, camera]);

  if (!held) return null;
  return createPortal(
    held === 'pin' ? (
      <group name="held-pin-fp" position={[0.28, -0.24, -0.5]} rotation={[-0.9, 0.3, 0.5]}>
        <PinMesh scale={1.6} />
      </group>
    ) : held === 'beer' ? (
      <FirstPersonBottle />
    ) : held === 'stick' ? (
      <FirstPersonStick />
    ) : (
      <group name="held-log-fp" position={[0.3, -0.26, -0.55]} rotation={[0.2, 0.5, 0.1]}>
        <LogMesh scale={0.5} />
      </group>
    ),
    camera,
  );
}
