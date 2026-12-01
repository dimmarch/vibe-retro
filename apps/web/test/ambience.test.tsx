import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { AudioListener, type Camera } from 'three';

// The Web Audio graph is checked by ear; here three's audio objects are inert stand-ins.
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>();
  class AudioListener extends three.Object3D {
    setMasterVolume() {
      return this;
    }
  }
  class PositionalAudio extends three.Object3D {
    panner = { panningModel: 'equalpower', positionX: { value: 0 }, positionY: { value: 0 }, positionZ: { value: 0 } };
    isPlaying = false;
    setRefDistance() {
      return this;
    }
    setRolloffFactor() {
      return this;
    }
    setDistanceModel() {
      return this;
    }
    setVolume() {
      return this;
    }
    setBuffer() {
      return this;
    }
    getOutput() {
      return {};
    }
    play() {
      return this;
    }
    stop() {
      return this;
    }
  }
  class AudioLoader {
    load() {}
  }
  return { ...three, AudioListener, PositionalAudio, AudioLoader };
});
vi.mock('../src/audio/synth', () => ({
  createCrackle: () => ({ connect() {} }),
  createCrickets: () => ({ connect() {} }),
}));

import { Ambience } from '../src/audio/Ambience';

class FakeContext extends EventTarget {
  static last: FakeContext | null = null;
  static initialState: AudioContextState = 'suspended';
  state: AudioContextState = FakeContext.initialState;
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });
  constructor() {
    super();
    FakeContext.last = this;
  }
}

const win = window as unknown as { AudioContext?: unknown };
let hidden = false;

beforeEach(() => {
  FakeContext.last = null;
  FakeContext.initialState = 'suspended';
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  win.AudioContext = FakeContext;
});
afterEach(() => {
  delete win.AudioContext;
});

const ctx = () => {
  if (!FakeContext.last) throw new Error('no AudioContext was created');
  return FakeContext.last;
};

describe('Ambience', () => {
  it('renders silently without Web Audio', async () => {
    delete win.AudioContext;
    const r = await ReactThreeTestRenderer.create(<Ambience enabled />);
    window.dispatchEvent(new Event('pointerdown'));
    await r.unmount();
    expect(FakeContext.last).toBeNull();
  });

  it('resumes the context on the first pointerdown when enabled', async () => {
    await ReactThreeTestRenderer.create(<Ambience enabled />);
    expect(ctx().resume).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctx().resume).toHaveBeenCalledTimes(1);
  });

  it('resumes on keydown, but not while disabled', async () => {
    const r = await ReactThreeTestRenderer.create(<Ambience enabled={false} />);
    window.dispatchEvent(new Event('keydown'));
    expect(ctx().resume).not.toHaveBeenCalled();
    await r.update(<Ambience enabled />);
    window.dispatchEvent(new Event('keydown'));
    expect(ctx().resume).toHaveBeenCalled();
  });

  it('suspends when disabled', async () => {
    const r = await ReactThreeTestRenderer.create(<Ambience enabled />);
    window.dispatchEvent(new Event('pointerdown'));
    await r.update(<Ambience enabled={false} />);
    expect(ctx().suspend).toHaveBeenCalled();
  });

  it('suspends while the tab is hidden and resumes on visible only if enabled', async () => {
    const r = await ReactThreeTestRenderer.create(<Ambience enabled />);
    window.dispatchEvent(new Event('pointerdown'));
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx().suspend).toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx().resume).toHaveBeenCalledTimes(2);

    await r.update(<Ambience enabled={false} />);
    ctx().resume.mockClear();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx().resume).not.toHaveBeenCalled();
  });

  it('suspends a context that starts running after an earlier gesture when disabled', async () => {
    FakeContext.initialState = 'running';
    await ReactThreeTestRenderer.create(<Ambience enabled={false} />);
    expect(ctx().suspend).toHaveBeenCalled();
  });

  it('suspends when the context switches to running on its own while disabled', async () => {
    await ReactThreeTestRenderer.create(<Ambience enabled={false} />);
    expect(ctx().suspend).not.toHaveBeenCalled();
    ctx().state = 'running';
    ctx().dispatchEvent(new Event('statechange'));
    expect(ctx().suspend).toHaveBeenCalled();
  });

  it('keeps the listener off the camera unless the context is running', async () => {
    const seen: { camera?: Camera } = {};
    const Probe = () => {
      seen.camera = useThree((st) => st.camera);
      return null;
    };
    const tree = (enabled: boolean) => (
      <>
        <Probe />
        <Ambience enabled={enabled} />
      </>
    );
    const onCamera = () => seen.camera!.children.some((c) => c instanceof AudioListener);
    const r = await ReactThreeTestRenderer.create(tree(false));
    expect(onCamera()).toBe(false);
    // A context that turns running on its own while sound is off is suspended, listener still detached.
    ctx().state = 'running';
    ctx().dispatchEvent(new Event('statechange'));
    expect(onCamera()).toBe(false);

    await r.update(tree(true));
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctx().resume).toHaveBeenCalled();
    ctx().dispatchEvent(new Event('statechange')); // the browser reports 'running'
    expect(ctx().state).toBe('running');
    expect(onCamera()).toBe(true);

    await r.update(tree(false));
    expect(onCamera()).toBe(false);
    await r.unmount();
  });

  it('closes the context on unmount and stops listening', async () => {
    const r = await ReactThreeTestRenderer.create(<Ambience enabled />);
    const c = ctx();
    await r.unmount();
    expect(c.close).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pointerdown'));
    expect(c.resume).not.toHaveBeenCalled();
  });
});
