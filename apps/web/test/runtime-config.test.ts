import { afterEach, describe, expect, it } from 'vitest';
import { shareUrl } from '../src/runtimeConfig';

const loc = { origin: 'http://localhost:8080', pathname: '/r/AbCd1234', search: '', hash: '' };

afterEach(() => {
  delete window.__CAMPFIRE__;
});

describe('shareUrl', () => {
  it('falls back to the browser origin when config.js is absent', () => {
    expect(shareUrl(loc)).toBe('http://localhost:8080/r/AbCd1234');
  });

  it('falls back to the browser origin when publicUrl is empty', () => {
    window.__CAMPFIRE__ = { publicUrl: '' };
    expect(shareUrl(loc)).toBe('http://localhost:8080/r/AbCd1234');
  });

  it('uses PUBLIC_URL as the base, ignoring trailing slashes', () => {
    window.__CAMPFIRE__ = { publicUrl: 'https://retro.example.com/' };
    expect(shareUrl(loc)).toBe('https://retro.example.com/r/AbCd1234');
  });

  it('keeps a path prefix from PUBLIC_URL', () => {
    window.__CAMPFIRE__ = { publicUrl: 'https://example.com/campfire' };
    expect(shareUrl({ ...loc, search: '?x=1' })).toBe('https://example.com/campfire/r/AbCd1234?x=1');
  });
});
