import { useEffect, useRef, useState, type AnimationEvent } from 'react';
import { useUi } from '../state/ui';

/** Safety net if `animationend` never arrives (hidden tab, animations disabled): a bit past the 2.2 s effect. */
export const ENTRANCE_FALLBACK_MS = 2400;

/** How long the screen stays black after the stranger catches us, before the eyes open again. */
export const BLACKOUT_MS = 1000;

/**
 * Replays of the entrance after blackouts (see useUi.blackout) since mount: `replay` counts them (a key for a fresh
 * <Entrance>), `holding` is true for BLACKOUT_MS after each, while the screen stays black before the eyes open.
 */
export function useBlackout(): { replay: number; holding: boolean } {
  const blackouts = useUi((s) => s.blackouts);
  const before = useRef(blackouts);
  const replay = blackouts - before.current;
  // The last replay whose black hold is over: derived, so the black frame shows on the very render of a blackout.
  const [heldFor, setHeldFor] = useState(0);
  useEffect(() => {
    if (replay === 0) return;
    const timer = setTimeout(() => setHeldFor(replay), BLACKOUT_MS);
    return () => clearTimeout(timer);
  }, [replay]);
  return { replay, holding: replay > heldFor };
}

/** Body class that blurs and darkens the 3D scene while the eyes open (see styles.css). */
const SCENE_CLASS = 'entrance-playing';

type Props = {
  /** False: a plain black screen (the scene is not ready yet). True: the eyes open once. */
  active: boolean;
  /** The effect is over; the owner unmounts the overlay. Called once. */
  onDone(): void;
};

/**
 * First-person "eyes opening" over the scene when entering a newly created room: two black eyelids
 * with feathered edges part from a slit, blink halfway and open fully, while the scene sharpens
 * from a blur. With `prefers-reduced-motion` it is a plain fade from black (CSS only).
 * Once playing it lets the pointer through, so clicks and pointer lock work straight away.
 */
export function Entrance({ active, onDone }: Props) {
  const done = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDoneRef.current();
  };

  useEffect(() => {
    if (!active) return;
    document.body.classList.add(SCENE_CLASS);
    const timer = setTimeout(finish, ENTRANCE_FALLBACK_MS);
    return () => {
      clearTimeout(timer);
      document.body.classList.remove(SCENE_CLASS);
    };
  }, [active]);

  // Only the overlay's own animation marks the end; the lids' animationend events bubble up here too.
  const onAnimationEnd = (e: AnimationEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) finish();
  };

  return (
    <div className={active ? 'entrance entrance--playing' : 'entrance'} aria-hidden="true" onAnimationEnd={onAnimationEnd}>
      <div className="entrance-lid entrance-lid--top" />
      <div className="entrance-lid entrance-lid--bottom" />
    </div>
  );
}
