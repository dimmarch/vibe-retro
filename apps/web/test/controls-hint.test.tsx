import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ControlsHint } from '../src/ui/ControlsHint';
import { useUi } from '../src/state/ui';

describe('ControlsHint', () => {
  it('lists Esc next to Shift for the cursor', () => {
    useUi.setState({ hintsHidden: false });
    render(<ControlsHint />);
    expect(screen.getByText('Shift / Esc').closest('li')).toHaveTextContent('Shift / Esc — курсор');
  });
});
