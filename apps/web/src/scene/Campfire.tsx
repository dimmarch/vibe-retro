import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  SpriteMaterial,
  type PointLight,
  type Sprite,
} from 'three';
import { fireVisualAt } from '@campfire/shared';
import { useRoom } from '../state/room';
import { makePixelTexture } from './textures';
import { FIRE_LIGHT, easeToward, fireLook, flareBoost, withFlare } from './fireLook';

export { FIRE_LIGHT };

const FLAME_COUNT = 9; // rising tongues
const CORE_COUNT = 3; // steady bright cubes at the base
const SPARK_COUNT = 16;
const STONE_COUNT = 11;
const STONE_RING = 0.85;

const YELLOW = new Color('#ffe27a');
const ORANGE = new Color('#ff8a1f');
const RED = new Color('#d8361a');
const SPARK_HOT = new Color('#ffc04a');
const SPARK_COLD = new Color('#b8300f');

const unitBox = new BoxGeometry(1, 1, 1);
const logGeo = new BoxGeometry(1.15, 0.17, 0.17);
const embersGeo = new BoxGeometry(0.75, 0.05, 0.75);
const glowPlaneGeo = new PlaneGeometry(1, 1);

const fireHitGeo = new BoxGeometry(1.7, 1.2, 1.7);
const fireHitMat = new MeshBasicMaterial({ visible: false });

const fireMaterial = () => new MeshBasicMaterial({ toneMapped: false, fog: false });
const flameMat = fireMaterial();
const sparkMat = fireMaterial();
const embersMat = new MeshBasicMaterial({ color: '#e0521a', toneMapped: false });
const stoneMat = new MeshLambertMaterial({ map: makePixelTexture('stone', '#8c867c') });
const firewoodMat = new MeshLambertMaterial({ map: makePixelTexture('bark', '#4e3420', 7) });

// Soft radial glow (linear filtering on purpose: it is light, not a pixel surface).
function glowTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx && typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,190,110,1)');
    g.addColorStop(0.35, 'rgba(255,130,50,0.45)');
    g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}
const glowTex = glowTexture();

/** Additive glow sprite material (halo around fire, lanterns). */
export function glowSpriteMaterial(color: string, opacity: number): SpriteMaterial {
  return new SpriteMaterial({
    map: glowTex,
    color,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity,
    fog: false,
    toneMapped: false,
  });
}
const haloMat = glowSpriteMaterial('#ff9a4a', 0.55);
const groundGlowMat = new MeshBasicMaterial({
  map: glowTex,
  color: '#ff8a3a',
  blending: AdditiveBlending,
  transparent: true,
  depthWrite: false,
  opacity: 0.3,
  toneMapped: false,
});

// Deterministic per-campfire layout.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Sum of incommensurate sines in [-1, 1]: cheap organic flicker. */
export const flicker = (t: number) =>
  0.55 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 13.1 + 1.3) + 0.15 * Math.sin(t * 23.7 + 0.7);

type Particle = { x: number; z: number; life: number; speed: number; size: number; spin: number };

export function Campfire() {
  const light = useRef<PointLight>(null);
  const flames = useRef<InstancedMesh>(null);
  const sparks = useRef<InstancedMesh>(null);
  const halo = useRef<Sprite>(null);
  const strength = useRef(1);

  const layout = useMemo(() => {
    const r = rng(42);
    const stones = Array.from({ length: STONE_COUNT }, (_, i) => {
      const a = (i / STONE_COUNT) * Math.PI * 2 + r() * 0.2;
      const s = 0.24 + r() * 0.12;
      return { x: Math.sin(a) * STONE_RING, z: Math.cos(a) * STONE_RING, s, h: s * (0.7 + r() * 0.3), yaw: r() };
    });
    const flameParts: Particle[] = Array.from({ length: FLAME_COUNT }, (_, i) => {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 0.28;
      return {
        x: Math.sin(a) * d,
        z: Math.cos(a) * d,
        life: i / FLAME_COUNT,
        speed: 0.9 + r() * 0.5,
        size: 0.24 + r() * 0.16,
        spin: r() * Math.PI,
      };
    });
    const sparkParts: Particle[] = Array.from({ length: SPARK_COUNT }, (_, i) => ({
      x: (r() - 0.5) * 0.5,
      z: (r() - 0.5) * 0.5,
      life: i / SPARK_COUNT,
      speed: 0.25 + r() * 0.25,
      size: 0.035 + r() * 0.03,
      spin: r() * Math.PI * 2,
    }));
    return { stones, flameParts, sparkParts };
  }, []);

  const stones = useRef<InstancedMesh>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const tmp = useMemo(() => new Color(), []);

  useLayoutEffect(() => {
    const mesh = stones.current;
    if (!mesh) return;
    layout.stones.forEach((st, i) => {
      dummy.position.set(st.x, st.h / 2, st.z);
      dummy.rotation.set(0, st.yaw, 0);
      dummy.scale.set(st.s, st.h, st.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // Colours must exist before the first render so the shader is compiled with instance colours.
    for (let i = 0; i < FLAME_COUNT + CORE_COUNT; i++) flames.current?.setColorAt(i, YELLOW);
    for (let i = 0; i < SPARK_COUNT; i++) sparks.current?.setColorAt(i, SPARK_HOT);
  }, [layout, dummy]);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const dt = Math.min(delta, 0.1);

    const { fire, fireFlareAt } = useRoom.getState();
    const now = performance.now();
    // Only the base strength is eased; the flare is a short burst on top, so it is neither smoothed away nor clamped.
    strength.current = easeToward(strength.current, fireVisualAt(fire, now), dt);
    const look = withFlare(fireLook(strength.current), flareBoost(now - fireFlareAt));

    if (halo.current) halo.current.scale.set(look.halo, look.halo, 1);
    if (light.current) {
      light.current.intensity = look.light + (FIRE_LIGHT.flicker * flicker(t) * look.light) / FIRE_LIGHT.base;
      light.current.distance = look.distance;
      light.current.position.x = Math.sin(t * 5.1) * 0.06;
      light.current.position.z = Math.cos(t * 4.3) * 0.06;
    }

    const fm = flames.current;
    if (fm) {
      layout.flameParts.forEach((p, i) => {
        p.life = (p.life + dt * p.speed) % 1;
        const l = p.life;
        const converge = 1 - l * 0.7;
        dummy.position.set(p.x * converge + Math.sin(t * 3 + i) * 0.03, 0.14 + l * look.flameHeight, p.z * converge);
        dummy.rotation.set(0, p.spin + l, 0);
        const s = p.size * look.flameScale * (1 - l * 0.75);
        dummy.scale.set(s, s * 1.15, s);
        dummy.updateMatrix();
        fm.setMatrixAt(i, dummy.matrix);
        if (l < 0.35) tmp.copy(YELLOW).lerp(ORANGE, l / 0.35);
        else tmp.copy(ORANGE).lerp(RED, (l - 0.35) / 0.65);
        fm.setColorAt(i, tmp);
      });
      for (let c = 0; c < CORE_COUNT; c++) {
        const a = (c / CORE_COUNT) * Math.PI * 2;
        const pulse = 1 + 0.12 * Math.sin(t * 9 + c * 2);
        dummy.position.set(Math.sin(a) * 0.12, 0.2, Math.cos(a) * 0.12);
        dummy.rotation.set(0, a, 0);
        dummy.scale.set(0.3 * pulse, 0.34 * pulse, 0.3 * pulse);
        dummy.updateMatrix();
        fm.setMatrixAt(FLAME_COUNT + c, dummy.matrix);
        fm.setColorAt(FLAME_COUNT + c, tmp.copy(YELLOW).lerp(ORANGE, 0.25 + 0.25 * Math.sin(t * 6 + c)));
      }
      fm.instanceMatrix.needsUpdate = true;
      if (fm.instanceColor) fm.instanceColor.needsUpdate = true;
    }

    const sm = sparks.current;
    if (sm) {
      layout.sparkParts.forEach((p, i) => {
        p.life += dt * p.speed * look.sparkSpeed;
        if (p.life >= 1) {
          // Recycle: respawn at the fire with a fresh drift.
          p.life -= 1;
          p.x = (Math.random() - 0.5) * 0.5;
          p.z = (Math.random() - 0.5) * 0.5;
          p.spin = Math.random() * Math.PI * 2;
        }
        const l = p.life;
        const drift = l * l * 0.6;
        dummy.position.set(
          p.x + Math.sin(p.spin + t * 1.7) * drift,
          0.5 + l * 3.4,
          p.z + Math.cos(p.spin + t * 1.3) * drift,
        );
        dummy.rotation.set(t * 2 + i, t * 3, 0);
        const s = p.size * (1 - l);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        sm.setMatrixAt(i, dummy.matrix);
        sm.setColorAt(i, tmp.copy(SPARK_HOT).lerp(SPARK_COLD, l));
      });
      sm.instanceMatrix.needsUpdate = true;
      if (sm.instanceColor) sm.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group name="campfire">
      <pointLight
        ref={light}
        position-y={FIRE_LIGHT.y}
        color={FIRE_LIGHT.color}
        intensity={FIRE_LIGHT.base}
        distance={FIRE_LIGHT.distance}
        decay={FIRE_LIGHT.decay}
      />
      <instancedMesh ref={stones} args={[unitBox, stoneMat, STONE_COUNT]} />
      <mesh geometry={logGeo} material={firewoodMat} position-y={0.085} rotation-y={Math.PI / 4} />
      <mesh geometry={logGeo} material={firewoodMat} position-y={0.085} rotation-y={-Math.PI / 4} />
      <mesh geometry={logGeo} material={firewoodMat} position-y={0.2} rotation-y={0.2} />
      <mesh geometry={embersGeo} material={embersMat} position-y={0.03} />
      <instancedMesh ref={flames} args={[unitBox, flameMat, FLAME_COUNT + CORE_COUNT]} frustumCulled={false} />
      <instancedMesh ref={sparks} args={[unitBox, sparkMat, SPARK_COUNT]} frustumCulled={false} />
      {/* F target for feeding the fire: the stone ring */}
      <mesh geometry={fireHitGeo} material={fireHitMat} position-y={0.6} userData={{ interact: 'fire' }} />
      <sprite ref={halo} material={haloMat} position-y={0.7} scale={[3.2, 3.2, 1]} />
      <mesh
        geometry={glowPlaneGeo}
        material={groundGlowMat}
        rotation-x={-Math.PI / 2}
        position-y={0.015}
        scale={[11, 11, 1]}
      />
    </group>
  );
}
