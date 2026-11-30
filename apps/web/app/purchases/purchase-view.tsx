'use client';

import { orderStatusLabels } from '@/lib/order-presenters';
import { useEffect, useMemo, useState } from 'react';
import {
  browserPurchaseClient,
  purchaseFailure,
  sha256File,
  type PaymentProof,
  type Purchase,
  type PurchaseClient,
  type PurchasePackage,
} from '@/api-clients/purchase-client';
import { EmptyState, Feedback, PageHeader, Skeleton, StatusBadge } from '../ui';
import { useSessionContext } from '../session-context';
import { controlClassName } from '../components/forms';
import { Button } from '../components/actions';
import { Panel } from '../components/admin/admin-ui';
import { formatRupiah } from '../lib/formatters';
import { timezoneLabel } from '../classes/class-slot-presenters';
import { localeIntl, useBahasa } from '../lib/bahasa';
const scanLabels: Record<string, string> = {
  PENDING: 'Sedang dipindai',
  CLEAN: 'Bersih',
  REJECTED: 'Ditolak',
  INFECTED: 'Tidak aman',
  ERROR: 'Pemeriksaan gagal',
};

// Satu sumber label status pesanan dengan halaman member dan antrean staf.
const purchaseStatusLabels: Record<string, string> = orderStatusLabels;
type PurchaseAction = 'packages' | 'proof' | 'scan' | 'submit';

export function PurchaseView({
  client = browserPurchaseClient,
  branchOverride,
  digestFile = sha256File,
  access,
}: {
  client?: PurchaseClient;
  branchOverride?: { id: string; name: string; timezone: string };
  digestFile?: (file: File) => Promise<string>;
  access?: { isCustomer: boolean; canSubmit: boolean };
}) {
  const { t, bahasa } = useBahasa();
  const sessionContext = useSessionContext();
  const isCustomer =
    access?.isCustomer ??
    Boolean(
      sessionContext?.status === 'authenticated' &&
      sessionContext.session?.roles.includes('CUSTOMER'),
    );
  const [flowBranch, setFlowBranch] = useState<{
    id: string;
    name: string;
    timezone: string;
  } | null>(null);
  const [requestedPackageId, setRequestedPackageId] = useState('');
  const [continuationSlot, setContinuationSlot] = useState('');
  const branch = branchOverride ?? sessionContext?.activeBranch ?? flowBranch;
  const canSubmit =
    access?.canSubmit ??
    Boolean(
      sessionContext?.status === 'authenticated' &&
      sessionContext.hasCapability('customer:self', 'package:read'),
    );
  const authorityKey = sessionContext?.session?.id ?? 'test';
  const [packages, setPackages] = useState<PurchasePackage[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedClassTypeId, setSelectedClassTypeId] = useState('');
  const [proof, setProof] = useState<PaymentProof | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>();
  const [intentKey, setIntentKey] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState<PurchaseAction | null>(null);
  const loading = busyAction !== null;
  const selected = useMemo(
    () => packages.find((item) => item.id === selectedId) ?? null,
    [packages, selectedId],
  );
  const selectedClassTypes = useMemo(
    () => (selected?.classTypeScopes ?? []).filter((scope) => scope.active),
    [selected],
  );

  useEffect(() => {
    if (!isCustomer) return;
    const query = new URLSearchParams(window.location.search);
    const branchId = query.get('branch');
    setRequestedPackageId(query.get('package') ?? '');
    setContinuationSlot(query.get('slot') ?? '');
    if (branchId) setFlowBranch({ id: branchId, name: t('Studio pilihan'), timezone: 'Asia/Jakarta' });
  }, [isCustomer]);

  useEffect(() => {
    setPackages([]);
    setSelectedId('');
    setSelectedClassTypeId('');
    setProof(null);
    setSelectedFile(null);
    setPurchase(null);
    setNextCursor(undefined);
    setIntentKey('');
    setMessage('');
    setError('');
  }, [branch?.id, authorityKey]);

  const run = async (actionName: PurchaseAction, action: () => Promise<void>) => {
    setBusyAction(actionName);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(purchaseFailure(cause));
    } finally {
      setBusyAction(null);
    }
  };
  const loadPackages = (cursor?: string) =>
    run('packages', async () => {
      if (!branch) return;
      const result = await client.list(branch.id, cursor);
      setPackages((current) => (cursor ? [...current, ...result.items] : result.items));
      setNextCursor(result.nextCursor);
      setMessage(result.items.length ? t('Paket aktif berhasil dimuat.') : t('Belum ada paket aktif.'));
    });

  useEffect(() => {
    if (!branch?.id || !requestedPackageId || !canSubmit) return;
    void run('packages', async () => {
      const result = await client.list(branch.id);
      setPackages(result.items);

      const requestedPackage = result.items.find(({ id }) => id === requestedPackageId) ?? null;
      const requestedClassTypes =
        requestedPackage?.classTypeScopes?.filter((scope) => scope.active) ?? [];

      setSelectedId(requestedPackage?.id ?? '');
      setSelectedClassTypeId(
        requestedClassTypes.length === 1 ? requestedClassTypes[0]!.classTypeId : '',
      );
      setMessage(
        requestedPackage ? t('Paket pilihan siap diproses.') : t('Paket pilihan tidak lagi tersedia.'),
      );
    });
  }, [branch?.id, canSubmit, client, requestedPackageId]);

  if (!isCustomer) return null;
  if (!branch)
    return (
      <section className="rounded-dd-xl border border-dd-line bg-dd-surface p-6" aria-labelledby="purchase-title">
        <PageHeader
          eyebrow={t('Pengajuan customer')}
          title={t('Beli paket')}
          titleId="purchase-title"
          description={t('Pilih cabang aktif terlebih dahulu untuk melihat paket yang tersedia.')}
        />
        <Feedback kind="warning">{t('Cabang aktif wajib dipilih secara eksplisit.')}</Feedback>
      </section>
    );

  return (
    <section className="rounded-dd-xl border border-dd-line bg-dd-surface p-6" aria-labelledby="purchase-title">
      <PageHeader
        eyebrow={`${branch.name} · ${timezoneLabel(branch.timezone)}`}
        title={t('Beli paket')}
        titleId="purchase-title"
        description={t('Pilih paket, periksa bukti pembayaran secara privat, lalu kirim pengajuan.')}
        context={
          <>
            <StatusBadge tone="info">{t('Verifikasi Manual')}</StatusBadge>
            <StatusBadge tone="info">{t('Bukti privat')}</StatusBadge>
          </>
        }
      />
      <div className="my-4 flex items-center gap-3">
        <Button
          variant="secondary"
          loading={busyAction === 'packages'}
          loadingLabel={t('Memuat paket…')}
          disabled={loading || !canSubmit}
          onClick={() => void loadPackages()}
        >
          {t('Muat paket')}
        </Button>
      </div>
      {packages.length > 0 && (
        <div className="my-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={t('Paket aktif')}>
          {packages.map((item) => (
            <label
              className={`cursor-pointer rounded-dd-lg border p-4 transition ${
                selectedId === item.id
                  ? 'border-dd-forest bg-dd-surface-muted ring-2 ring-dd-forest/20'
                  : 'border-dd-line bg-white hover:border-dd-forest/40'
              }`}
              key={item.id}
            >
              <input
                className={controlClassName}
                type="radio"
                name="package"
                value={item.id}
                checked={selectedId === item.id}
                onChange={() => {
                  const activeClassTypes =
                    item.classTypeScopes?.filter((scope) => scope.active) ?? [];

                  setSelectedId(item.id);
                  setSelectedClassTypeId(
                    activeClassTypes.length === 1 ? activeClassTypes[0]!.classTypeId : '',
                  );
                  setProof(null);
                  setSelectedFile(null);
                  setPurchase(null);
                  setIntentKey('');
                }}
              />
              <strong>{item.name}</strong>
              <span>
                {t('{n} sesi · {hari} hari', { n: item.sessionCount, hari: item.durationDays })}
              </span>
              <b>{formatRupiah(item.priceRp)}</b>
              <small>
                {t('{n} jenis kelas tersedia', { n: item.classTypeScopes?.filter((scope) => scope.active).length ?? 0 })}
              </small>
              <small>
                {t('Efektif {mulai}–{akhir}', {
                  mulai: item.effectiveFrom.toLocaleDateString(localeIntl(bahasa)),
                  akhir: item.effectiveUntil?.toLocaleDateString(localeIntl(bahasa)) ?? t('tanpa akhir'),
                })}
              </small>
            </label>
          ))}
        </div>
      )}
      {!loading && packages.length === 0 && (
        <EmptyState title={t('Belum ada paket')} description={t('Muat paket aktif untuk cabang ini.')} />
      )}
      {nextCursor && (
        <Button
          variant="secondary"
          loading={busyAction === 'packages'}
          loadingLabel={t('Memuat paket…')}
          disabled={loading}
          onClick={() => void loadPackages(nextCursor)}
        >
          {t('Muat paket berikutnya')}
        </Button>
      )}
      {selected && selectedClassTypes.length > 1 && (
        <label>
          {t('Jenis kelas')}
          <select
            className={controlClassName}
            value={selectedClassTypeId}
            required
            onChange={(event) => {
              setSelectedClassTypeId(event.target.value);
              setProof(null);
              setSelectedFile(null);
              setPurchase(null);
              setIntentKey('');
            }}
          >
            <option value="">{t('Pilih jenis kelas')}</option>
            {selectedClassTypes.map((scope) => (
              <option key={scope.id} value={scope.classTypeId}>
                {scope.classType?.name ?? t('Kelas •{kode}', { kode: scope.classTypeId.slice(-6) })}
              </option>
            ))}
          </select>
        </label>
      )}

      {selected && selectedClassTypes.length === 0 && (
        <Feedback kind="warning">{t('Paket ini belum memiliki jenis kelas aktif.')}</Feedback>
      )}

      {selected && (
        <form
          aria-label={purchase ? t('Ganti bukti pembayaran') : t('Upload bukti pembayaran')}
          onSubmit={(event) => {
            event.preventDefault();
            if (!selectedClassTypeId) {
              setError(t('Pilih jenis kelas terlebih dahulu.'));
              return;
            }
            if (!selectedFile?.size) {
              setError(t('Pilih file PNG, JPEG, atau PDF terlebih dahulu.'));
              return;
            }
            const file = selectedFile;
            void run('proof', async () => {
              const sha256 = await digestFile(file);
              const issued = await client.issue({
                branchId: branch.id,
                packageId: selected.id,
                fileName: file.name,
                mimeType: file.type,
                sizeBytes: file.size,
                sha256,
              });
              setProof(issued);
              const finalized = await client.finalize(issued.id, sha256, file.size);
              setProof(finalized);
              if (purchase && finalized.scanStatus === 'CLEAN') {
                const replacementKey = crypto.randomUUID();
                await client.replace(purchase.id, finalized.id, purchase.version, replacementKey);
                setMessage(t('Bukti pengganti diterima dan menunggu hasil authoritative terbaru.'));
              } else {
                setMessage(
                  finalized.scanStatus === 'CLEAN'
                    ? t('Bukti dinyatakan bersih dan siap digunakan.')
                    : t('Status bukti: {status}.', { status: t(scanLabels[finalized.scanStatus] ?? finalized.scanStatus) }),
                );
              }
            });
          }}
        >
          <label>
            {purchase ? t('Bukti pengganti') : t('Bukti pembayaran')}
            <input
              className={controlClassName}
              name="proof"
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <p className="text-sm text-dd-muted">
            {t('Format PNG, JPEG, atau PDF (maks. 5MB). Verifikasi keamanan file dilakukan sebelum pengunggahan.')}
          </p>
          <Button
            type="submit"
            loading={busyAction === 'proof'}
            loadingLabel={purchase ? t('Memeriksa bukti pengganti…') : t('Mengunggah bukti…')}
            disabled={loading}
          >
            {purchase ? t('Periksa bukti pengganti') : t('Unggah dan periksa')}
          </Button>
        </form>
      )}
      {proof && (
        <div className="flex items-center gap-3 rounded-dd-md border border-dd-line bg-dd-surface-muted p-3 text-sm" aria-live="polite">
          <StatusBadge
            tone={
              proof.scanStatus === 'CLEAN'
                ? 'success'
                : proof.scanStatus === 'PENDING'
                  ? 'info'
                  : 'danger'
            }
          >
            {t(scanLabels[proof.scanStatus] ?? proof.scanStatus)}
          </StatusBadge>
          <span>
            {proof.fileName || t('Bukti pembayaran')} · {proof.mimeType || t('metadata privat')}
          </span>
          {proof.scanStatus === 'PENDING' && (
            <Button
              variant="secondary"
              size="sm"
              loading={busyAction === 'scan'}
              loadingLabel={t('Memeriksa status…')}
              disabled={loading}
              onClick={() => void run('scan', async () => setProof(await client.status(proof.id)))}
            >
              {t('Periksa status scan')}
            </Button>
          )}
        </div>
      )}
      {selected && proof?.scanStatus === 'CLEAN' && !purchase && (
        <Panel
          className="grid gap-3 border-dd-warning/30 bg-dd-warning-soft p-4 text-sm text-dd-warning"
          aria-label={t('Konfirmasi pengajuan pembelian')}
        >
          <strong>{t('Konfirmasi pengajuan pembelian')}</strong>
          <p>
            {t('{nama} · {n} sesi selama {hari} hari.', { nama: selected.name, n: selected.sessionCount, hari: selected.durationDays })}
          </p>
          <p>
            {t('Total pembayaran {nominal}. Pengajuan akan diproses dan menunggu verifikasi admin.', { nominal: formatRupiah(selected.priceRp) })}
          </p>
          <Button
            disabled={loading || !canSubmit || !selectedClassTypeId}
            loading={busyAction === 'submit'}
            loadingLabel={t('Mengirim pengajuan…')}
            onClick={() =>
              void run('submit', async () => {
                const key = intentKey || crypto.randomUUID();
                if (!intentKey) setIntentKey(key);
                const result = await client.submit(
                  selected.id,
                  proof.id,
                  branch.id,
                  selectedClassTypeId,
                  key,
                );
                setPurchase(result);
                setMessage(
                  result.status === 'PENDING'
                    ? t('Pengajuan pembelian paket berhasil dikirim dan menunggu verifikasi admin.')
                    : t('Status pembelian: {status}.', { status: t(purchaseStatusLabels[result.status] ?? result.status) }),
                );
              })
            }
          >
            {t('Kirim pengajuan')}
          </Button>
        </Panel>
      )}
      {purchase && (
        <Feedback kind="status">
          {t('Status pembelian: {status}. Referensi •{kode}.', { status: t(purchaseStatusLabels[purchase.status] ?? purchase.status), kode: purchase.id.slice(-6) })}{' '}
          {continuationSlot && (
            <span>
              {t('Setelah paket disetujui,')}{' '}
              <a href={`/bookings/new?slot=${encodeURIComponent(continuationSlot)}`}>
                {t('lanjutkan booking kelas')}
              </a>
              .
            </span>
          )}
        </Feedback>
      )}
      {loading && <Skeleton label={t('Memproses pembelian paket')} />}
      {message && !loading && <Feedback kind="status">{message}</Feedback>}
      {error && <Feedback kind="error">{t(error)}</Feedback>}
    </section>
  );
}
