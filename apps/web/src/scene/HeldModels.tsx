import { CylinderGeometry, MeshLambertMaterial } from 'three';
import type { RoastLevel } from '@campfire/shared';
import { MARSHMALLOW_COLORS } from './marshmallow';
import { MarshmallowFlame } from './marshmallowFlames';

/** Length of the marshmallow stick (scale 1). */
export const STICK_LEN = 0.6;

// Shapes follow the beer crate's Bottle and the woodpile's rolled-off log in Decor.tsx.
const cyl = (r: number, h: number, seg = 10) => new CylinderGeometry(r, r, h, seg);
const geo = {
  body: cyl(0.056, 0.21),
  label: cyl(0.058, 0.085),
  shoulder: cyl(0.042, 0.035),
  neck: cyl(0.022, 0.09),
  cap: cyl(0.026, 0.014),
  log: cyl(0.13, 0.8, 8),
  ring: cyl(0.12, 0.004, 8),
  stick: cyl(0.007, STICK_LEN, 6),
  marshmallow: cyl(0.034, 0.05, 10),
};
// A little self-illumination keeps light marshmallows readable in the dark scene (as with faces).
const mallowMat = MARSHMALLOW_COLORS.map(
  (color, level) => new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: [0.45, 0.15, 0.08, 0.05][level] }),
);
const mat = {
  glass: new MeshLambertMaterial({ color: '#5a3412' }),
  label: new MeshLambertMaterial({ color: '#e8d9a8' }),
  cap: new MeshLambertMaterial({ color: '#d9a82e' }),
  bark: new MeshLambertMaterial({ color: '#8a5a3a' }),
  ring: new MeshLambertMaterial({ color: '#c89a60' }),
};

/** Beer bottle, base at the origin, standing along +Y. */
export function BeerBottleMesh({ scale = 1 }: { scale?: number }) {
  return (
    <group scale={scale}>
      <mesh geometry={geo.body} material={mat.glass} position-y={0.105} />
      <mesh geometry={geo.label} material={mat.label} position-y={0.11} />
      <mesh geometry={geo.shoulder} material={mat.glass} position-y={0.2275} />
      <mesh geometry={geo.neck} material={mat.glass} position-y={0.29} />
      <mesh geometry={geo.cap} material={mat.cap} position-y={0.342} />
    </group>
  );
}

/** Log centred at the origin, lying along Z (length 0.8 * scale), ring ends. */
export function LogMesh({ scale = 1 }: { scale?: number }) {
  return (
    <group scale={scale} rotation-x={Math.PI / 2}>
      <mesh geometry={geo.log} material={mat.bark} />
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={geo.ring} material={mat.ring} position-y={s * 0.401} />
      ))}
    </group>
  );
}

/** A thin stick from the grip (origin) along +Z, two marshmallows near its tip; flames over them when `burning`. */
export function MarshmallowStickMesh({ level, burning, scale = 1 }: { level: RoastLevel; burning: boolean; scale?: number }) {
  return (
    <group scale={scale}>
      <mesh geometry={geo.stick} material={mat.bark} rotation-x={Math.PI / 2} position-z={STICK_LEN / 2} />
      {[STICK_LEN - 0.17, STICK_LEN - 0.05].map((z, i) => (
        <group key={z} position-z={z}>
          <mesh name="marshmallow" geometry={geo.marshmallow} material={mallowMat[level]} rotation-x={Math.PI / 2} />
          {burning && <MarshmallowFlame seed={i * 0.37} />}
        </group>
      ))}
    </group>
  );
}
