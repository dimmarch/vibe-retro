import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, Group, MeshBasicMaterial, Vector3 } from 'three';
import { useUi } from '../state/ui';
import { creatureLayout, EYE_HEIGHT, owlSpot, type CreatureSpot } from './layout';
import { angleBetween, blinkOpen, humanAt, stepHuman, type HumanState } from './creatures';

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
/** Both eyes, centred at height `y` in the parent's frame; gap and size from the creature's spot. */
function Eyes({ y, z, spot, red = false }: { y: number; z: number; spot: CreatureSpot; red?: boolean }) {
  const { eyeGap: gap, eyeSize: size } = spot;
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
      {/* The head group sits at eye height: the eyes render exactly at spot.eyeY. */}
      <group ref={head} position={[0, spot.eyeY, sitting ? 0.05 : 0.45]}>
        <Part p={[0, -0.04, 0]} s={[0.3, 0.28, 0.3]} />
        <Part p={[0, -0.09, 0.22]} s={[0.14, 0.12, 0.22]} />
        <Part p={[-0.1, 0.14, -0.02]} s={[0.07, 0.14, 0.06]} />
        <Part p={[0.1, 0.14, -0.02]} s={[0.07, 0.14, 0.06]} />
        <Eyes y={0} z={0.16} spot={spot} />
      </group>
    </group>
  );
}

function Owl({ spot }: { spot: CreatureSpot }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => blink(ref.current, clock.elapsedTime, 77));
  // The body stands on the branch; the eyes, at spot.eyeY, sit EYE_HEIGHT.owlAbovePerch above that base.
  const base = spot.eyeY - EYE_HEIGHT.owlAbovePerch;
  return (
    <group ref={ref} name="creature:owl" position={[spot.x, base, spot.z]} rotation-y={spot.yaw}>
      <Part p={[0, 0.2, 0]} s={[0.32, 0.4, 0.28]} />
      <Part p={[0, 0.45, 0]} s={[0.34, 0.26, 0.28]} />
      <Part p={[-0.12, 0.64, 0]} s={[0.07, 0.12, 0.07]} />
      <Part p={[0.12, 0.64, 0]} s={[0.07, 0.12, 0.07]} />
      <Eyes y={EYE_HEIGHT.owlAbovePerch} z={0.14} spot={spot} />
    </group>
  );
}

declare global {
  interface Window {
    __stranger?: { leaving: number; charging: number };
  }
}

function Human({ spots }: { spots: CreatureSpot[] }) {
  const ref = useRef<Group>(null);
  const state = useRef<HumanState>(humanAt(spots, Math.floor(Math.random() * spots.length)));
  const tmp = useMemo(() => ({ dir: new Vector3(), pos: new Vector3() }), []);
  useFrame(({ camera }, dt) => {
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
      [state.current.pos[0] - tmp.pos.x, cur.eyeY - tmp.pos.y, state.current.pos[1] - tmp.pos.z],
    );
    const next = stepHuman(
      state.current,
      Math.min(dt, 0.1),
      { gazeActive, angleToEyes, camForward: [tmp.dir.x / h, tmp.dir.z / h], camPos: [tmp.pos.x, tmp.pos.z] },
      spots,
      Math.random,
    );
    if (import.meta.env.DEV && state.current.phase === 'idle' && (next.phase === 'leaving' || next.phase === 'charging')) {
      const c = (window.__stranger ??= { leaving: 0, charging: 0 });
      c[next.phase]++;
    }
    // He reached us: black out, then the eyes open again.
    if (state.current.phase === 'charging' && next.caught) useUi.getState().blackout();
    state.current = next;
    g.position.set(next.pos[0], 0, next.pos[1]);
    g.rotation.y = next.yaw;
    g.visible = next.phase !== 'hidden';
  });
  const init = state.current;
  const sp = spots[init.spot]!;
  const eyeY = sp.eyeY;
  return (
    <group ref={ref} name="creature:human" position={[init.pos[0], 0, init.pos[1]]} rotation-y={init.yaw}>
      <Part p={[-0.1, 0.45, 0]} s={[0.16, 0.9, 0.2]} />
      <Part p={[0.1, 0.45, 0]} s={[0.16, 0.9, 0.2]} />
      <Part p={[0, 1.2, 0]} s={[0.5, 0.65, 0.26]} />
      <Part p={[-0.34, 1.15, 0]} s={[0.12, 0.7, 0.14]} />
      <Part p={[0.34, 1.15, 0]} s={[0.12, 0.7, 0.14]} />
      <Part p={[0, eyeY - 0.03, 0]} s={[0.26, 0.3, 0.26]} />
      <Eyes y={eyeY} z={0.135} spot={sp} red />
    </group>
  );
}

/**
 * Wolves (the first with larger eyes, per its spot), the owl on this page load's perch and (outside the idle menu)
 * one red-eyed stranger at the edge of the firelight.
 */
export function Creatures({ human }: { human: boolean }): ReactNode {
  const { wolves, humanSpots } = useMemo(creatureLayout, []);
  const owl = useMemo(owlSpot, []);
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
