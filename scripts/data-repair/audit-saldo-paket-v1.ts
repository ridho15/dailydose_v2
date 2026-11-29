/**
 * Audit HANYA-BACA saldo sesi paket hasil migrasi V1 (laporan 29 November 2026: member yang sesinya
 * sudah habis masih terlihat punya 7 sesi dan bisa "Aktifkan lagi").
 *
 * Sebab: skrip migrasi mengambil saldo dari kolom `sisa` di dailydose_v1.order_pakets saat impor, dan
 * sinkronisasi susulan (migrate-delta-catchup.ts) memakai `update: {}`, sehingga sesi yang dipakai di V1
 * sesudah impor tidak pernah terpotong di V2. Booking V1 (BKG-V1-*) juga tidak memotong saldo.
 *
 * Skrip ini membandingkan, per paket migrasi yang masih bersisa:
 *   - sisa di V2 (paket_pelanggan.remainingSessions),
 *   - sisa terakhir di V1 (dailydose_v1.order_pakets.sisa), bila database V1 masih ada,
 *   - sesi yang sudah dipotong di V2 sesudah migrasi (buku besar ATTEND).
 * Sisa yang semestinya = max(0, sisa V1 - potongan V2). Paket dengan sisa V2 lebih besar dicetak.
 *
 * Tidak mengubah apa pun. Koreksi lewat aplikasi: Penyesuaian sesi (beralasan, tercatat di audit).
 *
 * Jalankan dari root repo:
 *   npx tsx scripts/data-repair/audit-saldo-paket-v1.ts                         # semua paket
 *   npx tsx scripts/data-repair/audit-saldo-paket-v1.ts --email=nama@contoh.com # satu member
 */
import { PrismaClient } from '../../apps/api/node_modules/@prisma/client';

const prisma = new PrismaClient();
const AWALAN_PAKET_V1 = '50000000-0000-4000-8000-';

const argEmail = process.argv.find((a) => a.startsWith('--email='))?.slice('--email='.length).trim().toLowerCase();

async function sisaV1(ids: number[]): Promise<Map<number, number> | null> {
  if (ids.length === 0) return new Map();
  try {
    const rows: Array<{ id: number | bigint; sisa: number | bigint | null }> = await prisma.$queryRawUnsafe(
      `SELECT id, sisa FROM dailydose_v1.order_pakets WHERE id IN (${ids.map(() => '?').join(',')})`,
      ...ids,
    );
    return new Map(rows.map((r) => [Number(r.id), Number(r.sisa ?? 0)]));
  } catch (error) {
    console.warn(`Database dailydose_v1 tidak bisa dibaca (${(error as Error).message.split('\n')[0]}).`);
    console.warn('Perbandingan dengan V1 dilewati; hanya booking V1 yang hadir yang dipakai sebagai petunjuk.\n');
    return null;
  }
}

async function main() {
  const paket = await prisma.paketPelanggan.findMany({
    where: {
      id: { startsWith: AWALAN_PAKET_V1 },
      remainingSessions: { gt: 0 },
      ...(argEmail ? { user: { email: argEmail } } : {}),
    },
    select: {
      id: true,
      totalSessions: true,
      remainingSessions: true,
      status: true,
      validUntil: true,
      user: { select: { email: true, displayName: true } },
      package: { select: { name: true } },
    },
    orderBy: { validUntil: 'desc' },
  });
  if (argEmail && paket.length === 0) {
    console.log(`Tidak ada paket migrasi V1 yang masih bersisa untuk ${argEmail}.`);
    return;
  }

  const v1 = await sisaV1(paket.map((p) => Number(p.id.slice(AWALAN_PAKET_V1.length))));
  const ids = paket.map((p) => p.id);
  const [potongan, bookingV1] = await Promise.all([
    prisma.sessionLedger.groupBy({
      by: ['customerPackageId'],
      where: { customerPackageId: { in: ids }, type: 'ATTEND' },
      _count: { _all: true },
    }),
    prisma.pemesananKelas.groupBy({
      by: ['customerPackageId'],
      where: { customerPackageId: { in: ids }, bookingNumber: { startsWith: 'BKG-V1-' }, status: { in: ['ATTENDED', 'NO_SHOW'] } },
      _count: { _all: true },
    }),
  ]);
  const dipotongV2 = new Map(potongan.map((r) => [r.customerPackageId, r._count._all]));
  const hadirV1 = new Map(bookingV1.map((r) => [r.customerPackageId, r._count._all]));

  const temuan = paket
    .map((p) => {
      const sisaDiV1 = v1?.get(Number(p.id.slice(AWALAN_PAKET_V1.length)));
      const potV2 = dipotongV2.get(p.id) ?? 0;
      const semestinya = sisaDiV1 === undefined ? null : Math.max(0, sisaDiV1 - potV2);
      return {
        email: p.user?.email ?? '-',
        nama: p.user?.displayName ?? '-',
        paket: p.package?.name ?? '-',
        idPaketPelanggan: p.id,
        status: p.status,
        berlakuSampai: p.validUntil.toISOString().slice(0, 10),
        total: p.totalSessions,
        sisaV2: p.remainingSessions,
        sisaV1: sisaDiV1 ?? null,
        dipotongDiV2: potV2,
        bookingV1Hadir: hadirV1.get(p.id) ?? 0,
        sisaSemestinya: semestinya,
      };
    })
    .filter((t) => argEmail || (t.sisaSemestinya !== null ? t.sisaV2 > t.sisaSemestinya : t.bookingV1Hadir > t.total - t.sisaV2));

  console.log(
    argEmail
      ? `Paket migrasi V1 milik ${argEmail}:`
      : `Paket migrasi V1 yang sisa sesinya di V2 lebih besar dari semestinya: ${temuan.length}`,
  );
  console.table(temuan);
  console.log('\nTidak ada data yang diubah. Koreksi: Member > paket > Penyesuaian sesi, kurangi sebanyak sisaV2 - sisaSemestinya.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
