import type { ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';

export const NIGHT_SKY = '#0d1433';
export const FOG_NEAR = 8;
export const FOG_FAR = 35;

/**
 * Full-viewport 3D canvas: full resolution, no antialiasing (the pixel look comes from
 * boxes + 16×16 nearest-filtered textures), night-blue background and distance fog.
 */
type Props = {
  children: ReactNode;
  /** Receives the WebGL canvas element once created (e.g. for pointer lock). */
  onCanvas?(el: HTMLCanvasElement): void;
};

export function SceneCanvas({ children, onCanvas }: Props) {
  return (
    <div className="scene-canvas">
      <Canvas
        flat
        gl={{ antialias: false }}
        dpr={[1, 2]}
        camera={{ fov: 70, near: 0.05, far: 80 }}
        onCreated={({ gl }) => onCanvas?.(gl.domElement)}
      >
        <color attach="background" args={[NIGHT_SKY]} />
        <fog attach="fog" args={[NIGHT_SKY, FOG_NEAR, FOG_FAR]} />
        {children}
      </Canvas>
    </div>
  );
}
