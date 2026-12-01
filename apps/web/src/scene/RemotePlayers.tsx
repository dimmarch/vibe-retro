import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useShallow } from 'zustand/react/shallow';
import type { Group } from 'three';
import { photoUrl, SEATS } from '@campfire/shared';
import { useRoom } from '../state/room';
import { Character, type CharacterPose } from './Character';
import { Interpolator } from './interp';

export const HEAD_YAW_LIMIT = 1.396; // ±80° between head and body
const WALK_SPEED_MIN = 0.2; // m/s
const SPEED_SMOOTHING = 10; // 1/s

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Everyone in the room except yourself. */
export function RemotePlayers() {
  const ids = useRoom(useShallow((s) => Object.keys(s.participants).filter((id) => id !== s.selfId)));
  return (
    <>
      {ids.map((id) => (
        <RemotePlayer key={id} userId={id} />
      ))}
    </>
  );
}

/**
 * One remote avatar. React renders only on user / seat changes; transforms go from the store into the
 * interpolator through a plain subscription, and the pose is applied in useFrame.
 */
function RemotePlayer({ userId }: { userId: string }) {
  const user = useRoom((s) => s.participants[userId]?.user);
  const seatId = useRoom((s) => s.participants[userId]?.seatId ?? null);
  const seat = useMemo(() => (seatId ? SEATS.find((s) => s.id === seatId) : undefined), [seatId]);

  const root = useRef<Group>(null);
  const pose = useRef<CharacterPose>({ headYaw: 0, headPitch: 0, walking: false });
  const motion = useRef({ bodyYaw: 0, speed: 0, last: null as [number, number] | null });
  const interp = useMemo(() => {
    const i = new Interpolator();
    const p = useRoom.getState().participants[userId];
    if (p) {
      i.push(performance.now(), p.pos, p.yaw, p.pitch);
      motion.current.bodyYaw = p.yaw;
    }
    return i;
  }, [userId]);

  useEffect(
    () =>
      useRoom.subscribe((s, prev) => {
        const p = s.participants[userId];
        const old = prev.participants[userId];
        if (!p || p === old) return;
        if (old && p.pos[0] === old.pos[0] && p.pos[1] === old.pos[1] && p.yaw === old.yaw && p.pitch === old.pitch) {
          return;
        }
        interp.push(performance.now(), p.pos, p.yaw, p.pitch);
      }),
    [userId, interp],
  );

  useFrame((_, delta) => {
    const g = root.current;
    if (!g) return;
    const s = interp.sample(performance.now());
    const m = motion.current;
    const dt = Math.max(delta, 1e-3);

    const speed = m.last ? Math.hypot(s.pos[0] - m.last[0], s.pos[1] - m.last[1]) / dt : 0;
    m.speed += (speed - m.speed) * Math.min(1, dt * SPEED_SMOOTHING);
    m.last = s.pos;

    if (seat) {
      m.bodyYaw = seat.yaw;
      g.position.set(seat.pos[0], 0, seat.pos[1]);
    } else {
      // Standing: the body turns only when the head would go past ±80°.
      const diff = wrapAngle(s.yaw - m.bodyYaw);
      if (Math.abs(diff) > HEAD_YAW_LIMIT) m.bodyYaw = wrapAngle(s.yaw - Math.sign(diff) * HEAD_YAW_LIMIT);
      g.position.set(s.pos[0], 0, s.pos[1]);
    }
    g.rotation.y = m.bodyYaw;
    pose.current.headYaw = clamp(wrapAngle(s.yaw - m.bodyYaw), -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
    pose.current.headPitch = s.pitch;
    pose.current.walking = !seat && m.speed > WALK_SPEED_MIN;
  });

  if (!user) return null;
  return (
    <group ref={root}>
      <Character
        outfit={user.outfit}
        avatarUrl={photoUrl(user.avatar)}
        name={user.name}
        seated={!!seat}
        pose={pose}
      />
    </group>
  );
}
