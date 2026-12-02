import { useEffect, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { useUi } from '../state/ui';
import { useRoom, currentSlots } from '../state/room';
import { heldItemOf } from '../state/slots';
import { PinMesh } from './Pin';
import { BeerBottleMesh, LogMesh } from './HeldModels';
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
    ) : (
      <group name="held-log-fp" position={[0.3, -0.26, -0.55]} rotation={[0.2, 0.5, 0.1]}>
        <LogMesh scale={0.5} />
      </group>
    ),
    camera,
  );
}
