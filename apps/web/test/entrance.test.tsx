import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { Entrance, ENTRANCE_FALLBACK_MS } from '../src/ui/Entrance';

const root = (c: HTMLElement) => c.querySelector('.entrance') as HTMLElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.classList.remove('entrance-playing');
});

describe('Entrance', () => {
  it('is a plain black screen until active, blocking input', () => {
    const { container } = render(<Entrance active={false} onDone={() => {}} />);
    expect(root(container)).toBeInTheDocument();
    expect(root(container)).not.toHaveClass('entrance--playing');
    expect(document.body).not.toHaveClass('entrance-playing');
  });

  it('plays the eyelids when active and blurs the scene meanwhile', () => {
    const { container, rerender } = render(<Entrance active={false} onDone={() => {}} />);
    rerender(<Entrance active onDone={() => {}} />);
    expect(root(container)).toHaveClass('entrance--playing');
    expect(container.querySelectorAll('.entrance-lid')).toHaveLength(2);
    expect(document.body).toHaveClass('entrance-playing');
  });

  it('finishes on its own animationend (not a lid one) and unblurs', () => {
    const onDone = vi.fn();
    const { container } = render(<Entrance active onDone={onDone} />);
    fireEvent.animationEnd(container.querySelector('.entrance-lid')!);
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.animationEnd(root(container));
    expect(onDone).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(ENTRANCE_FALLBACK_MS));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('falls back to a timer when animationend never fires', () => {
    const onDone = vi.fn();
    render(<Entrance active onDone={onDone} />);
    act(() => vi.advanceTimersByTime(ENTRANCE_FALLBACK_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('removes the scene blur when unmounted', () => {
    const { unmount } = render(<Entrance active onDone={() => {}} />);
    unmount();
    expect(document.body).not.toHaveClass('entrance-playing');
  });
});
