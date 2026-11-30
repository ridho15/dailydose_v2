import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { AppFeedbackProvider } from '../../components/app-feedback';
import { FotoProfilEditor } from './foto-profil-editor';

const tampil = (props: Partial<Parameters<typeof FotoProfilEditor>[0]> = {}) => {
  const client = { unggah: vi.fn().mockResolvedValue({ fotoProfil: 'v2' }), hapus: vi.fn().mockResolvedValue({ fotoProfil: null }) };
  const onBerubah = vi.fn();
  render(
    <AppFeedbackProvider>
      <FotoProfilEditor versi={null} nama="Maya" onBerubah={onBerubah} client={client} {...props} />
    </AppFeedbackProvider>,
  );
  return { client, onBerubah };
};

describe('Foto profil', () => {
  it('kamera depan untuk foto muka atau galeri; unggah lalu sesi dimuat ulang', async () => {
    const user = userEvent.setup();
    const { client, onBerubah } = tampil();
    expect(screen.getByRole('img', { name: 'Maya belum punya foto profil' })).toBeInTheDocument();
    const kamera = screen.getByLabelText('Ambil foto muka dengan kamera');
    expect(kamera).toHaveAttribute('capture', 'user');
    expect(kamera).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    expect(screen.getByLabelText('Pilih foto profil dari galeri')).not.toHaveAttribute('capture');
    const foto = new File(['x'], 'muka.jpg', { type: 'image/jpeg' });
    await user.upload(kamera, foto);
    expect(client.unggah).toHaveBeenCalledWith(foto);
    expect(onBerubah).toHaveBeenCalledWith('v2');
    expect(await screen.findByText('Foto profil tersimpan.')).toBeInTheDocument();
  });

  it('menolak di klien: bukan gambar dan lebih dari 8 MB; galat server diberi sebab dan solusi', async () => {
    const { client } = tampil({
      client: {
        unggah: vi.fn().mockRejectedValue(new ApiError('x', 422, { issues: [{ field: 'foto', issue: 'INVALID_IMAGE' }] })),
        hapus: vi.fn(),
      },
    });
    const galeri = screen.getByLabelText('Pilih foto profil dari galeri');
    fireEvent.change(galeri, { target: { files: [new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText('Pilih foto JPG, PNG, atau WEBP.')).toBeInTheDocument();
    const besar = new File([new Uint8Array(8_000_001)], 'besar.jpg', { type: 'image/jpeg' });
    fireEvent.change(galeri, { target: { files: [besar] } });
    expect(await screen.findByText(/lebih dari 8 MB/)).toBeInTheDocument();
    expect(client.unggah).not.toHaveBeenCalled();
    fireEvent.change(galeri, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    expect(await screen.findByText(/minimal 160 x 160 piksel/)).toBeInTheDocument();
  });

  it('hapus foto memakai dialog konfirmasi', async () => {
    const user = userEvent.setup();
    const { client, onBerubah } = tampil({ versi: 'v1' });
    expect(screen.getByRole('img', { name: 'Foto profil Maya' })).toHaveAttribute('src', '/api/v1/me/profile-photo?v=v1');
    await user.click(screen.getByRole('button', { name: 'Hapus foto' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Hapus foto' }));
    expect(client.hapus).toHaveBeenCalledTimes(1);
    expect(onBerubah).toHaveBeenCalledWith(null);
  });
});
