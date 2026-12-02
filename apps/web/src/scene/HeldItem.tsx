import { useEffect, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { useUi } from '../state/ui';
import { useRoom, currentSlots } from '../state/room';
import { heldItemOf } from '../state/slots';
import { PinMesh } from './Pin';
import { BeerBottleMesh, LogMesh } from './HeldModels';
import { sipPhase } from './Character';

const REST = { pos: [0.28, -0.24, -0.5], rot: [-0.3, 0.3, 0.2] } as const;
// Sip: bottle rises to the lower centre of the frame and tilts back.
const SIP = { pos: [0.02, -0.12, -0.35], rot: [0.9, 0, 0] } as const;

function FirstPersonBottle() {
  const g = useRef<Group>(null);
  useFrame(() => {
    const k = sipPhase(useRoom.getState().sipAt[useRoom.getState().selfId ?? ''], performance.now());
    if (!g.current) return;
    for (let i = 0; i < 3; i++) {
      g.current.position.setComponent(i, REST.pos[i]! + (SIP.pos[i]! - REST.pos[i]!) * k);
    }
    g.current.rotation.set(
      REST.rot[0] + (SIP.rot[0] - REST.rot[0]) * k,
      REST.rot[1] + (SIP.rot[1] - REST.rot[1]) * k,
      REST.rot[2] * (1 - k),
    );
  });
  return (
    <group ref={g} name="held-beer-fp" position={[...REST.pos]} rotation={[...REST.rot]}>
      <BeerBottleMesh scale={1.1} />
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
