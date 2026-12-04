import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TableActionMenu, type ActionMenuItem } from './table-action-menu';

describe('TableActionMenu', () => {
  it('renders trigger button and toggles menu on click', async () => {
    const user = userEvent.setup();
    const handleEdit = vi.fn();
    const handleDelete = vi.fn();

    const items: ActionMenuItem[] = [
      { id: 'edit', label: 'Edit item', onClick: handleEdit },
      { id: 'delete', label: 'Hapus item', onClick: handleDelete, tone: 'danger', divider: true },
    ];

    render(<TableActionMenu items={items} label="Aksi baris" />);

    const button = screen.getByRole('button', { name: 'Aksi baris' });
    expect(button).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Edit item/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Hapus item/i })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: /Edit item/i }));
    expect(handleEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on Escape key press', async () => {
    const user = userEvent.setup();
    const items: ActionMenuItem[] = [{ id: 'edit', label: 'Edit' }];

    render(<TableActionMenu items={items} />);

    await user.click(screen.getByRole('button', { name: 'Pilihan tindakan' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renders links for items with href', async () => {
    const user = userEvent.setup();
    const items: ActionMenuItem[] = [
      { id: 'detail', label: 'Lihat detail', href: '/workspace/test/123' },
    ];

    render(<TableActionMenu items={items} />);

    await user.click(screen.getByRole('button', { name: 'Pilihan tindakan' }));
    const link = screen.getByRole('menuitem', { name: /Lihat detail/i });
    expect(link).toHaveAttribute('href', '/workspace/test/123');
  });

  it('returns null if all items are hidden', () => {
    const items: ActionMenuItem[] = [{ id: '1', label: 'Hidden', hidden: true }];
    const { container } = render(<TableActionMenu items={items} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('merender menu via portal ke document.body agar tidak terpotong overflow tabel dan flip ke atas saat dekat dasar viewport', async () => {
    const user = userEvent.setup();
    const items: ActionMenuItem[] = [
      { id: 'edit', label: 'Edit item' },
      { id: 'delete', label: 'Hapus item', tone: 'danger' },
    ];
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });

    const { container } = render(
      <div className="overflow-hidden" data-testid="table-wrapper">
        <TableActionMenu items={items} label="Aksi baris bawah" />
      </div>,
    );

    const button = screen.getByRole('button', { name: 'Aksi baris bawah' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      top: 540,
      bottom: 584,
      left: 700,
      right: 744,
      width: 44,
      height: 44,
      x: 700,
      y: 540,
      toJSON: () => ({}),
    });

    await user.click(button);
    const menu = screen.getByRole('menu');
    // Menu tidak berada di dalam pembungkus overflow-hidden melainkan di document.body.
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(menu.parentElement).toBe(document.body);
    expect(menu).toHaveAttribute('data-placement', 'top');
    expect(menu).toHaveClass('fixed');

    // Klik di luar (termasuk scroll container/window) menutup menu.
    window.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    await user.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
  });
});
