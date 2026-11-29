import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { KelasMeja } from '@/api-clients/check-in-desk-client';
import { InstrukturBelumHadir } from './check-in-desk-view';

const MULAI = new Date('2026-11-29T03:00:00Z').getTime();
const kelas = (o: Partial<KelasMeja> = {}): KelasMeja =>
  ({
    id: 'slot-1',
    startAt: new Date(MULAI).toISOString(),
    endAt: new Date(MULAI + 60 * 60_000).toISOString(),
    namaKelas: 'Reformer Group',
    namaStudio: null,
    namaInstruktur: 'Viola',
    instrukturBelumHadir: true,
    status: 'CONFIRMED',
    ...o,
  }) as KelasMeja;

describe('InstrukturBelumHadir', () => {
  it('OB menandai instruktur hadir dengan alasan wajib; lewat 10 menit diberi tanda Super Owner diberi tahu', async () => {
    const user = userEvent.setup();
    const tandai = vi.fn().mockResolvedValue({});
    const onDone = vi.fn();
    render(<InstrukturBelumHadir kelas={[kelas()]} now={MULAI + 20 * 60_000} timezone="Asia/Jakarta" wajibAlasan tandai={tandai} onDone={onDone} />);
    expect(screen.getByText('Instruktur belum tercatat')).toBeInTheDocument();
    expect(screen.getByText(/10.00 · Reformer Group · lewat 10 menit, Super Owner diberi tahu/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tandai hadir' }));
    await user.click(screen.getByRole('button', { name: 'Simpan hadir' }));
    expect(tandai).not.toHaveBeenCalled();
    expect(screen.getByText(/alasan minimal 5 karakter/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Alasan dicatat manual (wajib)'), 'QR tidak terbaca');
    await user.click(screen.getByRole('button', { name: 'Simpan hadir' }));
    expect(tandai).toHaveBeenCalledWith('slot-1', 'QR tidak terbaca');
    expect(onDone).toHaveBeenCalledWith('Viola');
  });

  it('tidak tampil sebelum 45 menit menjelang kelas, sesudah tercatat, atau untuk kelas batal', () => {
    const { container, rerender } = render(
      <InstrukturBelumHadir kelas={[kelas()]} now={MULAI - 60 * 60_000} timezone="Asia/Jakarta" wajibAlasan={false} tandai={vi.fn()} onDone={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<InstrukturBelumHadir kelas={[kelas({ instrukturBelumHadir: false })]} now={MULAI} timezone="Asia/Jakarta" wajibAlasan={false} tandai={vi.fn()} onDone={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<InstrukturBelumHadir kelas={[kelas({ status: 'CANCELLED' })]} now={MULAI} timezone="Asia/Jakarta" wajibAlasan={false} tandai={vi.fn()} onDone={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
