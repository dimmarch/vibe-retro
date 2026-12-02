import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { DRUNK, drunkAt, useDrunk } from '../state/drunk';

/** Blurs the WebGL canvas element itself (not `.scene-canvas`, whose entrance animation owns `filter`). */
export function DrunkBlur() {
  const el = useThree((s) => s.gl.domElement);

  useEffect(
    () => () => {
      el.style.filter = '';
    },
    [el],
  );

  useFrame(() => {
    const px = Math.round(drunkAt(useDrunk.getState().drunk, performance.now()) * DRUNK.maxBlurPx * 10) / 10;
    const css = px > 0 ? `blur(${px}px)` : '';
    if (el.style.filter !== css) el.style.filter = css;
  });

  return null;
}
