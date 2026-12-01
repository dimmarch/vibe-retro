import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@react-three/fiber', () => ({ Canvas: () => <div data-testid="canvas" /> }));

import { SceneCanvas } from '../src/scene/SceneCanvas';

describe('SceneCanvas', () => {
  it('layers a decorative vignette over the 3D canvas', () => {
    const { container } = render(<SceneCanvas>{null}</SceneCanvas>);
    const vignette = container.querySelector('.scene-canvas > .scene-vignette');
    expect(vignette).not.toBeNull();
    expect(vignette?.getAttribute('aria-hidden')).toBe('true');
  });
});
