import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { AudioContext as ThreeAudioContext, AudioListener, AudioLoader, PositionalAudio } from 'three';
import { owlSpot } from '../scene/layout';
import { BIRD_GAP_S, birdPosition, CRICKET_POSITIONS, FIRE_POSITION, nextGap, OWL_GAP_S, type Vec3 } from './schedule';
import { createCrackle, createCrickets } from './synth';

/** Overall level: quiet background, well under full scale. */
const MASTER_GAIN = 0.35;

/** Inverse distance model: gain = ref / (ref + rolloff * (d - ref)) beyond `ref`. */
type Voice = { ref: number; rolloff: number; volume: number };
/** Loudest on the logs (~1.0 at 3 m), faint at the clearing edge (~0.23 at 12 m). */
const FIRE: Voice = { ref: 2, rolloff: 1.2, volume: 1.6 };
const CRICKET: Voice = { ref: 3, rolloff: 1, volume: 0.25 };
const OWL: Voice = { ref: 8, rolloff: 1, volume: 0.6 };
const BIRD: Voice = { ref: 8, rolloff: 1, volume: 0.5 };

const OWL_CLIP = '/sounds/owl.mp3';
const BIRD_CLIPS = ['/sounds/bird-1.mp3', '/sounds/bird-2.mp3', '/sounds/bird-3.mp3'];

const noop = () => {};

/**
 * Spatial night ambience (fire, crickets, owl, birds) heard through a listener on the camera.
 * Mounted only in the Room once joined. Plays after the first pointer/key gesture while `enabled` and the tab
 * is visible; unmounting closes the AudioContext. Without Web Audio it does nothing.
 */
export function Ambience({ enabled }: { enabled: boolean }): null {
  const camera = useThree((s) => s.camera);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const syncRef = useRef(noop);

  useEffect(() => {
    const Ctor = (window as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }
    // three's audio objects take the shared context; a fresh one per mount, since unmount closes it.
    ThreeAudioContext.setContext(ctx);
    const listener = new AudioListener();
    listener.setMasterVolume(MASTER_GAIN);
    // On the camera only while the context runs: AudioListener.updateMatrixWorld schedules ramps on its params every
    // frame, and with a suspended context (frozen currentTime) those would pile up.
    const attach = (on: boolean) => {
      if (on && listener.parent !== camera) camera.add(listener);
      else if (!on && listener.parent === camera) camera.remove(listener);
    };

    // Sources stay out of the scene graph: their panners are positioned directly.
    const voice = ([x, y, z]: Vec3, v: Voice) => {
      const a = new PositionalAudio(listener);
      a.panner.panningModel = 'HRTF';
      a.setDistanceModel('inverse');
      a.setRefDistance(v.ref);
      a.setRolloffFactor(v.rolloff);
      a.setVolume(v.volume);
      a.panner.positionX.value = x;
      a.panner.positionY.value = y;
      a.panner.positionZ.value = z;
      return a;
    };

    createCrackle(ctx).connect(voice(FIRE_POSITION, FIRE).getOutput());
    CRICKET_POSITIONS.forEach((p, i) => createCrickets(ctx, i + 1).connect(voice(p, CRICKET).getOutput()));

    const o = owlSpot();
    const owl = voice([o.x, o.eyeY, o.z], OWL);
    const bird = voice([0, 0, 0], BIRD);

    const buffers = new Map<string, AudioBuffer>();
    const loader = new AudioLoader();
    for (const url of [OWL_CLIP, ...BIRD_CLIPS]) {
      // A clip that fails to load is simply never played.
      loader.load(url, (b) => buffers.set(url, b), undefined, noop);
    }

    const play = (a: PositionalAudio, url: string | undefined) => {
      const buf = url && buffers.get(url);
      if (!buf || ctx.state !== 'running') return;
      if (a.isPlaying) a.stop();
      a.setBuffer(buf);
      a.play();
    };

    const timers: ReturnType<typeof setTimeout>[] = [];
    const every = (slot: number, gap: [number, number], fire: () => void) => {
      timers[slot] = setTimeout(() => {
        fire();
        every(slot, gap, fire);
      }, nextGap(gap, Math.random) * 1000);
    };
    every(0, OWL_GAP_S, () => play(owl, OWL_CLIP));
    every(1, BIRD_GAP_S, () => {
      const [x, y, z] = birdPosition(Math.random);
      bird.panner.positionX.value = x;
      bird.panner.positionY.value = y;
      bird.panner.positionZ.value = z;
      play(bird, BIRD_CLIPS[Math.floor(Math.random() * BIRD_CLIPS.length)]);
    });

    // Browsers only let audio start after a user gesture (the click that locks the pointer counts).
    let unlocked = ctx.state === 'running';
    const sync = () => {
      if (ctx.state === 'closed') return attach(false);
      if (enabledRef.current && !document.hidden) {
        attach(ctx.state === 'running');
        if (unlocked && ctx.state !== 'running') ctx.resume().then(sync, noop);
      } else {
        attach(false);
        if (ctx.state === 'running') ctx.suspend().catch(noop);
      }
    };
    const onGesture = () => {
      unlocked = true;
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
      sync();
    };
    // A context created after an earlier gesture may start 'suspended' and turn 'running' on its own
    // (Firefox, per spec): count that as unlocked and re-apply the toggle/visibility.
    const onState = () => {
      if (ctx.state === 'running') unlocked = true;
      sync();
    };
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
    document.addEventListener('visibilitychange', sync);
    ctx.addEventListener('statechange', onState);
    syncRef.current = sync;

    return () => {
      syncRef.current = noop;
      timers.forEach(clearTimeout);
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
      document.removeEventListener('visibilitychange', sync);
      ctx.removeEventListener('statechange', onState);
      attach(false);
      ctx.close().catch(noop);
    };
  }, [camera]);

  // Also runs right after mount: applies the initial toggle and attaches the listener if the context already runs.
  useEffect(() => syncRef.current(), [enabled]);

  return null;
}
