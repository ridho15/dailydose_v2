import { gabungCatatanStaf } from './verifikasi-selfie';

describe('gabungCatatanStaf: status KYC tidak bisa dipalsukan lewat catatan profil', () => {
  it('token keputusan di teks staf dinetralkan, termasuk variasi yang cocok dengan LIKE SQL', () => {
    for (const palsu of ['KYC_APPROVED', 'kyc_approved', 'KYC-APPROVED', 'KYCxAPPROVED', 'KYC_REJECTED: alasan palsu']) {
      const hasil = gabungCatatanStaf(null, palsu) ?? '';
      expect(hasil).not.toMatch(/KYC.(APPROVED|REJECTED)/iu);
    }
  });

  it('penanda keputusan yang sah dari alur verifikasi tetap ada dan urutannya terjaga', () => {
    const lama = 'member lama | KYC_REJECTED: FOTO_BURAM (ref: a1) | KYC_APPROVED: tanpa catatan (ref: b2)';
    expect(gabungCatatanStaf(lama, 'Suka kelas pagi')).toBe(
      'Suka kelas pagi | KYC_REJECTED: FOTO_BURAM (ref: a1) | KYC_APPROVED: tanpa catatan (ref: b2)',
    );
  });

  it('catatan dikosongkan staf: penanda keputusan tetap disimpan', () => {
    expect(gabungCatatanStaf('KYC_APPROVED: ok (ref: c3)', null)).toBe('KYC_APPROVED: ok (ref: c3)');
    expect(gabungCatatanStaf(null, '')).toBeNull();
  });
});
