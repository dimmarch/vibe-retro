import { rng } from '../scene/layout';

/** Events are scheduled this far ahead of `currentTime`, topped up every TICK_MS. */
const LOOKAHEAD_S = 0.3;
const TICK_MS = 100;

/**
 * Calls `tick` every TICK_MS until `ctx` closes. While the context is suspended its clock stands still,
 * so lookahead loops in `tick` schedule nothing new and no backlog builds up.
 */
function runScheduler(ctx: AudioContext, tick: () => void) {
  const id = setInterval(() => {
    if (ctx.state === 'closed') clearInterval(id);
    else tick();
  }, TICK_MS);
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'closed') clearInterval(id);
  });
}

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

const NOISE_S = 2;
const POPS_PER_S = 4;
const SNAP_CHANCE = 0.06;

/** Fire crackle: a soft band-passed noise bed plus random short pops (Poisson, ~4/s) and an occasional louder snap. */
export function createCrackle(ctx: AudioContext): AudioNode {
  const out = ctx.createGain();
  const noise = noiseBuffer(ctx, NOISE_S);

  const bed = ctx.createBufferSource();
  bed.buffer = noise;
  bed.loop = true;
  const bedFilter = ctx.createBiquadFilter();
  bedFilter.type = 'bandpass';
  bedFilter.frequency.value = 600;
  bedFilter.Q.value = 0.6;
  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.06;
  bed.connect(bedFilter).connect(bedGain).connect(out);
  bed.start();

  const pop = (t: number, snap: boolean) => {
    const len = snap ? 0.06 : 0.008 + Math.random() * 0.02;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = snap ? 1200 + Math.random() * 800 : 2000 + Math.random() * 3000;
    filter.Q.value = 1.5;
    const env = ctx.createGain();
    env.gain.setValueAtTime(snap ? 0.9 : 0.15 + Math.random() * 0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(filter).connect(env).connect(out);
    src.start(t, Math.random() * (NOISE_S - 0.1), len + 0.01);
  };

  let next = ctx.currentTime + 0.1;
  runScheduler(ctx, () => {
    while (next < ctx.currentTime + LOOKAHEAD_S) {
      pop(next, Math.random() < SNAP_CHANCE);
      next += -Math.log(1 - Math.random()) / POPS_PER_S;
    }
  });
  return out;
}

/** One cricket: trains of short ~4–5 kHz pulses; pitch, pulse count and rhythm come from `seed`. */
export function createCrickets(ctx: AudioContext, seed: number): AudioNode {
  const r = rng(seed);
  const pitch = 4000 + r() * 1000;
  const pulses = 3 + Math.floor(r() * 3);
  const pulseS = 0.012 + r() * 0.008;
  const pulseGapS = 0.03 + r() * 0.015;
  const chirpGapS = 0.6 + r() * 0.8;

  const osc = ctx.createOscillator();
  osc.frequency.value = pitch;
  const env = ctx.createGain();
  env.gain.value = 0;
  osc.connect(env);
  osc.start();

  let next = ctx.currentTime + r() * chirpGapS;
  runScheduler(ctx, () => {
    while (next < ctx.currentTime + LOOKAHEAD_S) {
      // Now and then a cricket skips a chirp, so the rhythm never sounds mechanical.
      if (Math.random() > 0.1) {
        const peak = 0.6 + Math.random() * 0.4;
        for (let p = 0; p < pulses; p++) {
          const t = next + p * pulseGapS;
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(peak, t + 0.003);
          env.gain.linearRampToValueAtTime(0, t + pulseS);
        }
      }
      next += chirpGapS * (0.85 + Math.random() * 0.3);
    }
  });
  return env;
}
