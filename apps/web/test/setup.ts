import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// jsdom has no canvas implementation: provide a no-op 2D context so procedural textures can be built.
HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
  return {
    canvas: this,
    fillStyle: '#000',
    strokeStyle: '#000',
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    fillRect() {},
    clearRect() {},
    strokeRect() {},
    fillText() {},
    drawImage() {},
    measureText: (text: string) => ({ width: text.length * 10 }),
  } as unknown as CanvasRenderingContext2D;
} as unknown as typeof HTMLCanvasElement.prototype.getContext;
