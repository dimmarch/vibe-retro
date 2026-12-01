import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, Group, MeshBasicMaterial, Vector3 } from 'three';
import { useUi } from '../state/ui';
import { creatureLayout, type CreatureSpot } from './layout';
import { angleBetween, blinkOpen, stepHuman, type HumanState } from './creatures';

const unitBox = new BoxGeometry(1, 1, 1);

// Bodies sit a hair above FOG_COLOR ('#05080f') and ignore the fog (it would erase them at 20-26 m): faint silhouettes.
const bodyMat = new MeshBasicMaterial({ color: '#0a0f1a', fog: false });
const eyeMat = (color: string) => new MeshBasicMaterial({ color, fog: false, toneMapped: false });
const eyeWhite = eyeMat('#f2f4ff');
const eyeRed = eyeMat('#ff2a1a');

type P3 = [number, number, number];
function Part({ p, s, rx = 0 }: { p: P3; s: P3; rx?: number }) {
  return <mesh geometry={unitBox} material={bodyMat} position={p} scale={s} rotation-x={rx} />;
}
function Eyes({ y, z, gap, size, red = false }: { y: number; z: number; gap: number; size: number; red?: boolean }) {
  const m = red ? eyeRed : eyeWhite;
  return (
    <>
      {[-1, 1].map((k) => (
        <mesh
          key={k}
          name="eye"
          geometry={unitBox}
          material={m}
          position={[(k * gap) / 2, y, z]}
          scale={[size, size, size * 0.5]}
        />
      ))}
    </>
  );
}

/** Toggles every descendant named 'eye' of `g` by the blink schedule. */
function blink(g: Group | null, t: number, seed: number) {
  if (!g) return;
  const open = blinkOpen(t, seed);
  g.traverse((o) => {
    if (o.name === 'eye') o.visible = open;
  });
}

function Wolf({ spot, seed, sitting }: { spot: CreatureSpot; seed: number; sitting: boolean }) {
  const ref = useRef<Group>(null);
  const head = useRef<Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (head.current) head.current.rotation.y = 0.105 * Math.sin(t * 0.35 + seed) * Math.sin(t * 0.13 + seed * 2);
    blink(ref.current, t, seed);
  });
  return (
    <group ref={ref} name="creature:wolf" position={[spot.x, 0, spot.z]} rotation-y={spot.yaw}>
      {sitting ? (
        <>
          <Part p={[0, 0.35, -0.1]} s={[0.4, 0.7, 0.4]} rx={0.35} />
          <Part p={[-0.15, 0.1, 0.15]} s={[0.12, 0.2, 0.3]} />
          <Part p={[0.15, 0.1, 0.15]} s={[0.12, 0.2, 0.3]} />
          <Part p={[0, 0.05, -0.4]} s={[0.12, 0.12, 0.4]} />
        </>
      ) : (
        <>
          <Part p={[0, 0.5, -0.1]} s={[0.4, 0.4, 0.9]} />
          {[-0.14, 0.14].flatMap((x) =>
            [-0.4, 0.2].map((z) => <Part key={`${x}${z}`} p={[x, 0.15, z]} s={[0.1, 0.3, 0.1]} />),
          )}
          <Part p={[0, 0.55, -0.7]} s={[0.1, 0.1, 0.5]} rx={-0.6} />
        </>
      )}
      <group ref={head} position={[0, spot.eyeY, sitting ? 0.05 : 0.45]}>
        <Part p={[0, 0, 0]} s={[0.3, 0.28, 0.3]} />
        <Part p={[0, -0.05, 0.22]} s={[0.14, 0.12, 0.22]} />
        <Part p={[-0.1, 0.18, -0.02]} s={[0.07, 0.14, 0.06]} />
        <Part p={[0.1, 0.18, -0.02]} s={[0.07, 0.14, 0.06]} />
        <Eyes y={0.04} z={0.16} gap={0.16} size={0.07} />
      </group>
    </group>
  );
}

function Owl({ spot }: { spot: CreatureSpot }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => blink(ref.current, clock.elapsedTime, 77));
  // eyeY is the eye height; the body sits 0.35 m below it, on the branch.
  const base = spot.eyeY - 0.35;
  return (
    <group ref={ref} name="creature:owl" position={[spot.x, base, spot.z]} rotation-y={spot.yaw}>
      <Part p={[0, 0.2, 0]} s={[0.32, 0.4, 0.28]} />
      <Part p={[0, 0.45, 0]} s={[0.34, 0.26, 0.28]} />
      <Part p={[-0.12, 0.64, 0]} s={[0.07, 0.12, 0.07]} />
      <Part p={[0.12, 0.64, 0]} s={[0.07, 0.12, 0.07]} />
      <Eyes y={0.47} z={0.14} gap={0.17} size={0.1} />
    </group>
  );
}

function Human({ spots }: { spots: CreatureSpot[] }) {
  const ref = useRef<Group>(null);
  const state = useRef<HumanState>({
    spot: Math.floor(Math.random() * spots.length),
    visible: true,
    stareS: 0,
    hiddenS: 0,
  });
  const tmp = useMemo(() => ({ dir: new Vector3(), pos: new Vector3() }), []);
  useFrame(({ camera, clock }, dt) => {
    const g = ref.current;
    if (!g) return;
    const cur = spots[state.current.spot]!;
    camera.getWorldDirection(tmp.dir);
    camera.getWorldPosition(tmp.pos);
    const h = Math.hypot(tmp.dir.x, tmp.dir.z) || 1;
    const ui = useUi.getState();
    const gazeActive = document.pointerLockElement != null && !ui.modal && !ui.menuOpen;
    const angleToEyes = angleBetween(
      [tmp.dir.x, tmp.dir.y, tmp.dir.z],
      [cur.x - tmp.pos.x, cur.eyeY - tmp.pos.y, cur.z - tmp.pos.z],
    );
    const next = stepHuman(
      state.current,
      Math.min(dt, 0.1),
      { gazeActive, angleToEyes, camForward: [tmp.dir.x / h, tmp.dir.z / h], camPos: [tmp.pos.x, tmp.pos.z] },
      spots,
      Math.random,
    );
    state.current = next;
    const sp = spots[next.spot]!;
    g.position.set(sp.x, 0, sp.z);
    g.rotation.y = sp.yaw;
    g.visible = next.visible;
    blink(g, clock.elapsedTime, 31);
  });
  const sp = spots[state.current.spot]!;
  const eyeY = sp.eyeY;
  return (
    <group ref={ref} name="creature:human" position={[sp.x, 0, sp.z]} rotation-y={sp.yaw}>
      <Part p={[-0.1, 0.45, 0]} s={[0.16, 0.9, 0.2]} />
      <Part p={[0.1, 0.45, 0]} s={[0.16, 0.9, 0.2]} />
      <Part p={[0, 1.2, 0]} s={[0.5, 0.65, 0.26]} />
      <Part p={[-0.34, 1.15, 0]} s={[0.12, 0.7, 0.14]} />
      <Part p={[0.34, 1.15, 0]} s={[0.12, 0.7, 0.14]} />
      <Part p={[0, eyeY, 0]} s={[0.26, 0.3, 0.26]} />
      <Eyes y={eyeY + 0.03} z={0.135} gap={0.12} size={0.07} red />
    </group>
  );
}

/** Wolves, an owl and (outside the idle menu) one red-eyed stranger at the edge of the firelight. */
export function Creatures({ human }: { human: boolean }): ReactNode {
  const { wolves, owl, humanSpots } = useMemo(creatureLayout, []);
  return (
    <group name="creatures">
      {wolves.map((w, i) => (
        <Wolf key={i} spot={w} seed={i + 1} sitting={i === 1} />
      ))}
      <Owl spot={owl} />
      {human && <Human spots={humanSpots} />}
    </group>
  );
}
