import { useEffect } from 'react';
import { createPortal, useThree } from '@react-three/fiber';
import { useUi } from '../state/ui';
import { PinMesh } from './Pin';

/**
 * First-person view of the pin in hand: parented to the camera (view space, lower right, beyond the 0.05 near
 * plane). The camera itself is added to the scene so its children are rendered. The pin has no
 * userData.interact, so the crosshair raycast never sees it.
 */
export function HeldItem() {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const held = useUi((s) => s.heldSlot !== null);

  useEffect(() => {
    scene.add(camera);
    return () => {
      scene.remove(camera);
    };
  }, [scene, camera]);

  if (!held) return null;
  return createPortal(
    <group name="held-pin-fp" position={[0.28, -0.24, -0.5]} rotation={[-0.9, 0.3, 0.5]}>
      <PinMesh scale={1.6} />
    </group>,
    camera,
  );
}
