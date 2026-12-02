import type { ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';

export const NIGHT_SKY = '#0d1433';
/** Near-black forest dark: the far trees sink into it instead of fading into the sky blue. */
export const FOG_COLOR = '#05080f';
export const FOG_NEAR = 5;
export const FOG_FAR = 24;

/**
 * Full-viewport 3D canvas: full resolution, no antialiasing (the pixel look comes from
 * boxes + 16×16 nearest-filtered textures), night-blue sky and a dark distance fog
 * (the forest backdrop in World.tsx has the fog colour, so no sky shows between the far trees).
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
        <fog attach="fog" args={[FOG_COLOR, FOG_NEAR, FOG_FAR]} />
        {children}
      </Canvas>
      {/* Dark screen-edge vignette: the night closes in around the view (pointer-events: none). */}
      <div className="scene-vignette" aria-hidden="true" />
    </div>
  );
}
