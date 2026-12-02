import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '../src/ui/clipboard';

const setClipboard = (value: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true });

describe('copyText', () => {
  let execCommand: ReturnType<typeof vi.fn>;
  let copied: string | null;

  beforeEach(() => {
    copied = null;
    // Captures what is selected at the moment of the legacy copy command.
    execCommand = vi.fn(() => {
      copied = (document.activeElement as HTMLTextAreaElement | null)?.value ?? null;
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  });
  afterEach(() => setClipboard(undefined));

  it('uses the async clipboard when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    await copyText('http://host/r/abc123');
    expect(writeText).toHaveBeenCalledWith('http://host/r/abc123');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('falls back to the copy command on an insecure page without navigator.clipboard', async () => {
    setClipboard(undefined);
    await copyText('http://192.168.0.103:5173/r/abc123');
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(copied).toBe('http://192.168.0.103:5173/r/abc123');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('falls back when the async clipboard refuses', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    await copyText('abc');
    expect(copied).toBe('abc');
  });

  it('rejects when the fallback cannot copy either', async () => {
    setClipboard(undefined);
    execCommand.mockReturnValue(false);
    await expect(copyText('abc')).rejects.toThrow();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('gives focus back to the element that had it', async () => {
    setClipboard(undefined);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    await copyText('abc');
    expect(document.activeElement).toBe(input);
    input.remove();
  });
});
