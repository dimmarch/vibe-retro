import { BoxGeometry, MeshStandardMaterial } from 'three';

// Tip at the group origin, pointing along -Y: the needle runs up (+Y) from the tip, the head sits on top.
const NEEDLE_LENGTH = 0.14;
const geo = {
  needle: new BoxGeometry(0.012, NEEDLE_LENGTH, 0.012),
  head: new BoxGeometry(0.05, 0.05, 0.05),
};
const mat = {
  needle: new MeshStandardMaterial({ color: '#b8bcc4', metalness: 0.8, roughness: 0.35 }),
  head: new MeshStandardMaterial({ color: '#d22', roughness: 0.6 }),
};

/** Blocky push pin shared by the box, the board and the hand. Tip at the origin, pointing along -Y. */
export function PinMesh({ scale = 1 }: { scale?: number }) {
  return (
    <group scale={scale}>
      <mesh geometry={geo.needle} material={mat.needle} position-y={NEEDLE_LENGTH / 2} />
      <mesh geometry={geo.head} material={mat.head} position-y={NEEDLE_LENGTH + 0.025} />
    </group>
  );
}
