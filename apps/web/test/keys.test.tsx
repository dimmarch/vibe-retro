import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useKeys } from '../src/input/keys';
import { useUi } from '../src/state/ui';

function Probe({ onPress }: { onPress(code: string): boolean | void }) {
  useKeys(onPress);
  return null;
}

const press = (code: string, repeat = false) => {
  const e = new KeyboardEvent('keydown', { code, key: code, cancelable: true, repeat });
  window.dispatchEvent(e);
  return e;
};

afterEach(() => {
  cleanup();
  useUi.setState({ modal: null });
});

describe('useKeys', () => {
  it('notifies onPress of a fresh WASD press without consuming it', () => {
    const seen: string[] = [];
    render(<Probe onPress={(c) => { seen.push(c); return true; }} />);
    const e = press('KeyW');
    press('KeyW', true);
    expect(seen).toEqual(['KeyW']);
    expect(e.defaultPrevented).toBe(false);
  });

  it('swallows a key the scene handled: F opening the card editor must not type "f"/"а" into it', () => {
    render(<Probe onPress={(c) => c === 'KeyF'} />);
    expect(press('KeyF').defaultPrevented).toBe(true);
  });

  it('leaves unhandled keys to the browser', () => {
    render(<Probe onPress={() => false} />);
    expect(press('KeyF').defaultPrevented).toBe(false);
    expect(press('F5').defaultPrevented).toBe(false);
  });

  it('keeps swallowing a held F after it opened a modal, until the key is released', () => {
    render(<Probe onPress={(c) => c === 'KeyF'} />);
    expect(press('KeyF').defaultPrevented).toBe(true);
    useUi.setState({ modal: 'card' } as never);
    // The editor's textarea sits inside a modal that stops key events from bubbling to the window.
    const modal = document.createElement('div');
    const field = document.createElement('textarea');
    modal.append(field);
    document.body.append(modal);
    for (const t of ['keydown', 'keyup']) modal.addEventListener(t, (e) => e.stopPropagation());
    const inField = (type: string, repeat = false) => {
      const e = new KeyboardEvent(type, { code: 'KeyF', key: 'f', cancelable: true, bubbles: true, repeat });
      field.dispatchEvent(e);
      return e;
    };
    expect(inField('keydown', true).defaultPrevented).toBe(true);
    inField('keyup');
    expect(inField('keydown').defaultPrevented).toBe(false); // typing F in the editor works again
    modal.remove();
  });

  it('a fresh press of F types again even if its keyup was lost (e.g. Cmd held on macOS)', () => {
    render(<Probe onPress={(c) => c === 'KeyF'} />);
    press('KeyF'); // consumed by the scene; its keyup never arrives
    useUi.setState({ modal: 'card' } as never);
    const field = document.createElement('textarea');
    document.body.append(field);
    const e = new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', cancelable: true, bubbles: true });
    field.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    field.remove();
  });
});
