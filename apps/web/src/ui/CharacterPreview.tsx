import { useRef, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import type { Outfit } from '@campfire/shared';
import { Character } from '../scene/Character';

function Spinner({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.y += delta * 0.6;
  });
  return <group ref={ref}>{children}</group>;
}

type Props = { outfit: Outfit; avatarUrl: string | null };

export function CharacterPreview({ outfit, avatarUrl }: Props) {
  return (
    <div className="character-preview">
      <Canvas
        gl={{ antialias: false }}
        camera={{ position: [0, 1.1, 3.5], fov: 35 }}
        onCreated={({ camera }) => camera.lookAt(0, 0.9, 0)}
      >
        <ambientLight intensity={1.4} />
        <directionalLight position={[2, 3, 4]} intensity={1.6} />
        <Spinner>
          <Character outfit={outfit} avatarUrl={avatarUrl} showName={false} />
        </Spinner>
      </Canvas>
    </div>
  );
}
