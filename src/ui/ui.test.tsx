import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { formatShortcut } from './Kbd';

describe('ui', () => {
  it('Button en carga queda deshabilitado y marcado como ocupado', () => {
    render(<Button loading>Guardar</Button>);
    const b = screen.getByRole('button', { name: /guardar/i });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute('aria-busy', 'true');
  });

  it('Checkbox alterna con clic', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="Incluir" />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('formatShortcut adapta los atajos a la plataforma', () => {
    expect(formatShortcut('mod+shift+p', true)).toEqual(['⌘', '⇧', 'P']);
    expect(formatShortcut('mod+shift+p', false)).toEqual(['Ctrl', 'Shift', 'P']);
  });
});
