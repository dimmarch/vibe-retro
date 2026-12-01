import { Canvas } from '@react-three/fiber';
import type { Outfit } from '@campfire/shared';
import { Character } from '../scene/Character';
import { useDragYaw } from './useDragYaw';

/** `gearSeed`: seed of the random accessory mix; none = no accessories. */
type Props = { outfit: Outfit; avatarUrl: string | null; gearSeed?: string | null };

export function CharacterPreview({ outfit, avatarUrl, gearSeed = null }: Props) {
  const { yaw, dragging, bind } = useDragYaw();
  return (
    <div className={dragging ? 'character-preview dragging' : 'character-preview'} {...bind}>
      <Canvas
        gl={{ antialias: false }}
        camera={{ position: [0, 1.2, 4], fov: 35 }}
        onCreated={({ camera }) => camera.lookAt(0, 1.0, 0)}
      >
        <ambientLight intensity={1.4} />
        <directionalLight position={[2, 3, 4]} intensity={1.6} />
        <group rotation-y={yaw}>
          <Character outfit={outfit} avatarUrl={avatarUrl} gearSeed={gearSeed} showName={false} />
        </group>
      </Canvas>
    </div>
  );
}
