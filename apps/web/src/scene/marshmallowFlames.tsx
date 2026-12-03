import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, Color, MeshBasicMaterial, Quaternion, type Group, type Mesh, type Sprite } from 'three';
import { flicker, glowSpriteMaterial } from './Campfire';

const YELLOW = new Color('#ffe27a');
const ORANGE = new Color('#ff8a1f');
const RED = new Color('#d8361a');

const fireMat = (color: string) => new MeshBasicMaterial({ color, toneMapped: false, fog: false });
const unitBox = new BoxGeometry(1, 1, 1);
const glowMat = glowSpriteMaterial('#ff9a4a', 0.7);

/** Keeps the flames pointing up in the world however the stick is tilted. */
function useWorldUp(ref: React.RefObject<Group>) {
  const q = useRef(new Quaternion());
  useFrame(() => {
    const g = ref.current;
    if (!g?.parent) return;
    g.parent.getWorldQuaternion(q.current);
    g.quaternion.copy(q.current.invert());
  });
}

const TONGUES = 5;

/**
 * Small cubes rising off the marshmallow, shrinking and cooling yellow → orange → red like the campfire, with a
 * soft halo and a couple of sparks so the fire reads from across the camp. Group origin = the marshmallow's centre.
 */
export function MarshmallowFlame({ seed }: { seed: number }) {
  const g = useRef<Group>(null);
  useWorldUp(g);
  const cubes = useRef<(Mesh | null)[]>([]);
  const sparks = useRef<(Mesh | null)[]>([]);
  const halo = useRef<Sprite>(null);
  const mats = useRef(Array.from({ length: TONGUES }, () => fireMat('#ffe27a')));
  const sparkMats = useRef(Array.from({ length: 2 }, () => fireMat('#ffc04a')));
  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    cubes.current.forEach((m, i) => {
      if (!m) return;
      const t = (time * 1.6 + i / TONGUES + seed) % 1;
      const size = 0.04 * (1 - t * 0.8);
      m.position.set(Math.sin(i * 2.4 + time * 3) * 0.012 * t, 0.02 + t * 0.13, Math.cos(i * 1.7 + time * 2.5) * 0.01 * t);
      m.scale.setScalar(size);
      m.rotation.y = i + time;
      const c = mats.current[i]!.color;
      if (t < 0.5) c.copy(YELLOW).lerp(ORANGE, t * 2);
      else c.copy(ORANGE).lerp(RED, (t - 0.5) * 2);
    });
    sparks.current.forEach((m, i) => {
      if (!m) return;
      const t = (time * 0.7 + i * 0.5 + seed) % 1;
      m.position.set(Math.sin(i * 5 + t * 6) * 0.03, 0.05 + t * 0.3, 0);
      m.scale.setScalar(0.01 * (1 - t));
    });
    if (halo.current) halo.current.scale.setScalar(0.28 * (1 + 0.12 * flicker(time + seed)));
  });
  return (
    <group ref={g}>
      {mats.current.map((mat, i) => (
        <mesh key={i} name="marshmallow-flame" ref={(m) => (cubes.current[i] = m)} geometry={unitBox} material={mat} />
      ))}
      <sprite ref={halo} material={glowMat} position-y={0.05} />
      {sparkMats.current.map((mat, i) => (
        <mesh key={i} ref={(m) => (sparks.current[i] = m)} geometry={unitBox} material={mat} />
      ))}
    </group>
  );
}
