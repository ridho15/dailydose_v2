'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Calendar,
  CreditCard,
  FileText,
  Loader2,
  MapPin,
  Package,
  Phone,
  ShieldCheck,
  User,
  X,
  ZoomIn,
  AlertCircle,
  Clock,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Upload,
  Edit3,
  LogIn,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ActionGroup, Button, ButtonLink } from '../../components/actions';
import { PaketMemberView } from '../../workspace/paket-member/paket-member-view';
import { setSessionHint } from '../../api-clients/session-client';
import { Drawer, Modal, PreviewModal } from '../../components/app-feedback';
import { SearchSelect, TextInput } from '../../components/forms';
import { useSessionContext } from '../../session-context';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { AdminPageHeader } from '../../components/admin/admin-page-header';
import { alamatFotoPengguna, FotoProfil } from '../../components/foto-profil';
import { KirimQrWhatsApp } from '../../components/kirim-qr-whatsapp';
import { AssistedSaleDrawer } from '../../purchases/assisted-sale-drawer';
import { Badge, DataTable } from '../../components/admin/admin-ui';
import { SharedPackageMembersDialog } from '../../components/shared-package-members-dialog';
import { statusLabel } from '../../lib/status-labels';
import { customerStatusLabels, verificationStatusLabels } from '../customers-view';
import { customerClient, type CustomerDetail, type CustomerDetailDocument } from '../customer-client';
import { CustomerEditDrawer } from '../customer-edit-drawer';
import { verificationClient } from '../../api-clients/identity-verification-client';
import { localeIntl, useBahasa } from '../../lib/bahasa';

function CustomerDocumentCard({
  title,
  kind,
  doc,
  onZoom,
  onUpload,
  onError,
  uploading,
  canWrite,
  refreshKey,
}: {
  title: string;
  kind: 'KTP_FRONT' | 'SELFIE';
  doc?: CustomerDetailDocument;
  onZoom: (title: string, blobUrl: string) => void;
  onUpload?: (kind: 'KTP_FRONT' | 'SELFIE', base64: string, fileName: string) => Promise<void>;
  onError?: (msg: string) => void;
  uploading?: boolean;
  canWrite?: boolean;
  refreshKey?: number;
}) {
  const { t } = useBahasa();
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [cardSuccess, setCardSuccess] = useState<string>('');

  useEffect(() => {
    if (!cardSuccess) return;
    const timer = setTimeout(() => setCardSuccess(''), 4000);
    return () => clearTimeout(timer);
  }, [cardSuccess]);

  useEffect(() => {
    if (!doc?.id) {
      setBlobUrl('');
      return;
    }
    let active = true;
    let createdUrl = '';
    setLoading(true);
    setError(false);
    verificationClient
      .authorizeView(doc.id)
      .then(({ url }) => verificationClient.readPrivateFile(url))
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [doc?.id, doc?.uploadedAt, refreshKey]);

  return (
    <div className="flex flex-col overflow-hidden rounded-dd-lg border border-dd-line bg-white transition hover:">
      <div className="flex items-center justify-between border-b border-dd-line/80 px-4 py-3 bg-dd-surface-muted/30">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-dd-forest" />
          <strong className="text-sm font-semibold text-dd-ink">{title}</strong>
        </div>
        <div>
          {cardSuccess ? (
            <StatusBadge tone="success">{t('✓ Berhasil Diperbarui')}</StatusBadge>
          ) : doc || blobUrl ? (
            <StatusBadge tone="success">{t('Tersedia')}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{t('Belum Diunggah')}</StatusBadge>
          )}
        </div>
      </div>
      <div className="relative flex aspect-[16/10] w-full items-center justify-center bg-dd-surface-muted/40 p-2">
        {uploading && blobUrl && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/40 backdrop-blur-xs text-white rounded-dd-md">
            <Loader2 className="size-6 animate-spin text-white" />
            <span className="mt-1 text-xs font-semibold">{t('Mengunggah & memproses…')}</span>
          </div>
        )}
        {loading && !blobUrl ? (
          <div className="flex flex-col items-center gap-2 text-xs text-dd-muted animate-pulse">
            <Loader2 className="size-6 animate-spin text-dd-forest" />
            <span>{t('Memuat pratinjau aman…')}</span>
          </div>
        ) : blobUrl ? (
          <div className="group relative h-full w-full overflow-hidden rounded-dd-md">
            <img
              src={blobUrl}
              alt={title}
              className="h-full w-full object-contain transition group-hover:scale-102"
            />
            <button
              type="button"
              onClick={() => onZoom(title, blobUrl)}
              className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 backdrop-blur-xs transition group-hover:opacity-100 text-white font-medium text-xs gap-1.5 cursor-pointer"
            >
              <ZoomIn className="size-4" />{' '}{t('Perbesar Dokumen')}</button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5 p-4 text-center text-xs text-dd-muted">
            <AlertCircle className="size-6 text-dd-muted" />
            <span>{error ? t('Tidak dapat memuat berkas') : t('Dokumen belum tersedia pada akun ini')}</span>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between p-3 text-xs text-dd-muted border-t border-dd-line/60 bg-white">
        <span>{t('Format: {jenis}', { jenis: kind === 'KTP_FRONT' ? t('KTP Depan') : t('Foto Selfie') })}</span>
        <div className="flex items-center gap-3">
          {cardSuccess && (
            <span className="text-xs font-semibold text-dd-forest inline-flex items-center gap-1">
              <CheckCircle2 className="size-3.5" />{' '}{t('Berhasil diunggah!')}</span>
          )}
          {blobUrl && (
            <button
              type="button"
              onClick={() => onZoom(title, blobUrl)}
              className="font-semibold text-dd-forest hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <ZoomIn className="size-3.5" />{' '}{t('Lihat Detail')}</button>
          )}
          {canWrite && (
            <label className="font-semibold text-dd-forest hover:underline inline-flex items-center gap-1 cursor-pointer">
              <Upload className="size-3.5" />
              <span>{doc || blobUrl ? t('Ganti Foto') : t('Unggah Foto')}</span>
              <input
                id={kind === 'KTP_FRONT' ? 'upload-ktp-front' : 'upload-selfie'}
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file || !onUpload) return;
                  if (file.size > 8 * 1024 * 1024) {
                    onError?.(t('Ukuran berkas maksimal 8 MB. Silakan pilih foto dengan resolusi lebih rendah.'));
                    e.target.value = '';
                    return;
                  }

                  // Tampilkan pratinjau lokal seketika
                  const localPreview = URL.createObjectURL(file);
                  const prevUrl = blobUrl;
                  setBlobUrl(localPreview);
                  setError(false);
                  setCardSuccess('');

                  const reader = new FileReader();
                  reader.onload = async () => {
                    try {
                      const base64 = reader.result as string;
                      await onUpload(kind, base64, file.name);
                      setCardSuccess(t('Foto berhasil diunggah!'));
                    } catch {
                      setBlobUrl(prevUrl);
                      onError?.(t('Gagal mengunggah dokumen {nama}. Silakan coba kembali.', { nama: title }));
                    }
                  };
                  reader.readAsDataURL(file);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}

export function CustomerDetailView({ id }: { id: string }) {
  const { t, bahasa } = useBahasa();
  const sessionContext = useSessionContext();
  const session = sessionContext?.session;
  // Ubah profil, nonaktifkan, dan unggah dokumen dicek dengan `customer:write` atau `customer:manage`.
  const canWriteRole = Boolean(
    sessionContext?.hasCapability('customer:write') ||
    sessionContext?.hasCapability('customer:manage'),
  );
  const canImpersonate = Boolean(
    session?.roles?.includes('SUPER_OWNER') ||
    sessionContext?.hasCapability?.('customer:impersonate') ||
    session?.capabilities?.includes('customer:impersonate') ||
    session?.globalCapabilities?.includes('customer:impersonate'),
  );
  const canSell = Boolean(sessionContext?.hasCapability('purchase:record'));
  // Sama dengan detail paket: refund diproses Admin, Manager, Owner, atau Super Owner (PRD 5.17).
  const bolehRefund = Boolean(
    sessionContext?.session?.roles?.some((r) => ['ADMIN', 'MANAGER', 'OWNER', 'SUPER_OWNER'].includes(r)),
  );
  // Void dan pindah pembelian lunas hanya Super Owner (PRD 5.16).
  const bolehKoreksi = Boolean(sessionContext?.session?.roles?.includes('SUPER_OWNER'));
  const bisaRefundPaket = (cp: { status: string; remainingSessions: number }) =>
    bolehRefund && cp.status === 'ACTIVE' && cp.remainingSessions > 0;
  const saleBranch = sessionContext?.activeBranch ?? null;
  const saleBranches = (session?.branches ?? []).map((item) => ({ id: item.id, name: item.name }));
  const [saleOpen, setSaleOpen] = useState(false);
  const [customer, setCustomer] = useState<CustomerDetail>();
  // Pelanggan di luar cabang staf hanya bisa dilihat (kontak disamarkan); server menolak perubahan terhadapnya.
  const canWrite = canWriteRole && !customer?.contactMasked;
  // Sama dengan izin server: Admin/Manager (inisialisasi kredensial member) atau Super Owner.
  const canResetSandi = Boolean(
    sessionContext?.hasCapability('customer:credential:initialize', 'user:admin'),
  );
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [impersonateModalOpen, setImpersonateModalOpen] = useState(false);
  const [impersonateBusy, setImpersonateBusy] = useState(false);
  const [impersonateError, setImpersonateError] = useState('');
  const [zoomImage, setZoomImage] = useState<{ title: string; src: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'packages' | 'bookings'>('packages');

  // Reset Password State
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);

  // Document Upload State
  const [uploadingDoc, setUploadingDoc] = useState<string | null>(null);
  const [docRefreshKey, setDocRefreshKey] = useState(0);

  // Edit Profile Drawer & Status Modal State
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [selectedSharePackage, setSelectedSharePackage] = useState<any | null>(null);

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    let res = 'Dose';
    for (let i = 0; i < 8; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    res += '!';
    setNewPassword(res);
    setShowPassword(true);
  };

  const handleResetPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!newPassword.trim() || newPassword.length < 8) {
      setError(t('Kata sandi minimal 8 karakter.'));
      return;
    }
    setPasswordBusy(true);
    setError('');
    setSuccess('');
    try {
      await customerClient.resetPassword(id, newPassword.trim());
      setSuccess(t('Kata sandi akun {nama} berhasil diperbarui.', { nama: customer?.displayName ?? t('pelanggan') }));
      setPasswordModalOpen(false);
      setNewPassword('');
      setShowPassword(false);
    } catch (cause) {
      setError(customerClient.pesanResetSandi(cause));
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleUploadDocument = async (
    kind: 'KTP_FRONT' | 'SELFIE',
    base64: string,
    fileName: string,
  ) => {
    setUploadingDoc(kind);
    setError('');
    setSuccess('');
    try {
      await customerClient.uploadDocument(id, kind, { base64, fileName });
      setSuccess(t('Dokumen {jenis} berhasil diunggah.', { jenis: kind === 'KTP_FRONT' ? 'KTP' : t('Foto Selfie') }));
      setDocRefreshKey((k) => k + 1);
      await load();
    } catch (err) {
      setError(t('Gagal mengunggah dokumen {jenis}.', { jenis: kind === 'KTP_FRONT' ? 'KTP' : t('Foto Selfie') }));
      throw err;
    } finally {
      setUploadingDoc(null);
    }
  };

  const load = useCallback(async () => {
    try {
      setCustomer(await customerClient.detail(id));
      setError('');
    } catch {
      setError(t('Profil pelanggan tidak tersedia atau berada di luar hak akses Anda.'));
    }
  }, [id]);

  useEffect(() => void load(), [load]);

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await customerClient.updateProfile(
        id,
        {
          displayName: data.get('displayName'),
          username: String(data.get('username') || '').trim().toLowerCase() || null,
          email: data.get('email') || null,
          phoneE164: data.get('phoneE164'),
          preferredBranchId: data.get('preferredBranchId') || null,
          expectedVersion: customer.version,
          profile: {
            // NIK tidak diminta lagi (tanpa KTP); nilai lama dibiarkan apa adanya.
            nik: customer.profile?.nik ?? null,
            genderCode: String(data.get('genderCode') || '').trim() || null,
            birthDate: String(data.get('birthDate') || '').trim() || null,
            address: String(data.get('address') || '').trim() || null,
            emergencyContactName: String(data.get('emergencyContactName') || '').trim() || null,
            emergencyContactPhone: String(data.get('emergencyContactPhone') || '').trim() || null,
          },
          reason: String(data.get('reason') || '').trim() || 'Pembaruan profil pelanggan',
        },
        { idempotencyKey: crypto.randomUUID() },
      );
      setSuccess(t('Profil pelanggan berhasil diperbarui.'));
      setEditDrawerOpen(false);
      await load();
    } catch {
      setError(
        t('Perubahan profil belum dapat disimpan. Periksa kelengkapan data.'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) return;
    const data = new FormData(event.currentTarget);
    const action = customer.status === 'ACTIVE' ? 'deactivate' : 'reactivate';
    // Nonaktifkan wajib beralasan; tidak ada alasan bawaan buatan klien.
    const reason = String(data.get('reason') || '').trim();
    if (action === 'deactivate' && reason.length < 3) {
      setError(t('Alasan menonaktifkan akun wajib diisi (minimal 3 karakter).'));
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await customerClient.setStatus(
        id,
        action,
        {
          expectedVersion: customer.version,
          ...(reason ? { reason } : {}),
        },
        { idempotencyKey: crypto.randomUUID() },
      );
      setSuccess(
        action === 'deactivate'
          ? t('Akun pelanggan dinonaktifkan.')
          : t('Akun pelanggan diaktifkan kembali.'),
      );
      setStatusModalOpen(false);
      await load();
    } catch {
      setError(t('Status akun pelanggan belum dapat diubah.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleStopped() {
    if (!customer) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      if (customer.stoppedAt) {
        await customerClient.unmarkStopped(id);
        setSuccess(t('Pelanggan berhasil diaktifkan kembali dan dimasukkan ke antrean reminder.'));
      } else {
        await customerClient.markStopped(id, 'Ditandai berhenti oleh Manager');
        setSuccess(t('Pelanggan ditandai berhenti. Reminder otomatis WhatsApp telah dinonaktifkan.'));
      }
      await load();
    } catch {
      setError(t('Gagal mengubah status berhenti pelanggan. Periksa hak akses Anda.'));
    } finally {
      setBusy(false);
    }
  }

  if (!customer)
    return error ? (
      <Feedback kind="error">{error}</Feedback>
    ) : (
      <Skeleton label={t('Memuat profil pelanggan')} />
    );

  const selfieDoc = customer.identityDocuments.find((d) => d.kind === 'SELFIE');

  const nowForPackages = new Date();
  const activePackageCount = customer.customerPackages.filter(
    (cp) =>
      cp.status === 'ACTIVE' &&
      cp.remainingSessions > 0 &&
      (!cp.expiryAt || new Date(cp.expiryAt) >= nowForPackages),
  ).length;

  const cards = [
    { label: 'Total Order', value: customer._count.purchases ?? 0, icon: CreditCard },
    { label: 'Paket Dimiliki', value: customer._count.customerPackages ?? 0, icon: Package },
    { label: 'Total Booking', value: customer._count.customerBookings ?? 0, icon: Calendar },
    { label: 'Voucher Dipakai', value: customer._count.voucherRedemptions ?? 0, icon: CheckCircle2 },
    { label: 'Sesi Dibeli', value: customer.purchasedSessions ?? 0, icon: Clock },
  ];

  return (
    <section className="space-y-6">
      {/* Lightbox Zoom Modal */}
      <PreviewModal
        open={Boolean(zoomImage)}
        title={zoomImage?.title ?? t('Pratinjau Dokumen')}
        description={t('Dokumen identitas privat pelanggan.')}
        onClose={() => setZoomImage(null)}
        className="max-w-3xl"
      >
        {zoomImage && (
          <div className="flex items-center justify-center p-2 min-h-64">
            <img
              src={zoomImage.src}
              alt={zoomImage.title}
              className="max-h-[70vh] w-auto rounded-dd-md object-contain shadow-sm"
            />
          </div>
        )}
      </PreviewModal>

      {/* Back Link */}
      <Link
        className="inline-flex items-center gap-1.5 font-semibold text-dd-forest hover:underline text-sm"
        href="/customers"
      >
        <ArrowLeft className="size-4" />
        <span>{t('Kembali ke Data Pelanggan')}</span>
      </Link>

      {/* Profile Header Banner */}
      <div className="flex items-center gap-3">
        <FotoProfil src={alamatFotoPengguna(customer.id)} ukuran={64} alt={t('Foto profil {nama}', { nama: customer.displayName })} />
        <p className="m-0 text-sm text-dd-muted">{t('Foto profil dari member; ikon tampil bila member belum mengunggah.')}</p>
      </div>
      <AdminPageHeader
        title={customer.displayName}
        description={`${customer.email ?? t('Email belum tersedia')} · ${customer.phoneE164 ?? t('Telepon belum tersedia')}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <Button
                variant="secondary"
                onClick={() => setEditDrawerOpen(true)}
                leadingIcon={<Edit3 className="size-4" />}
              >{t('Edit profil')}</Button>
            )}
            {canWrite && canResetSandi && (
              <Button
                variant="secondary"
                onClick={() => {
                  setNewPassword('');
                  setShowPassword(false);
                  setPasswordModalOpen(true);
                }}
                leadingIcon={<KeyRound className="size-4" />}
              >{t('Reset kata sandi')}</Button>
            )}
            {customer.status === 'ACTIVE' && (
              <KirimQrWhatsApp
                userId={customer.id}
                nama={customer.displayName}
                punyaNomor={Boolean(customer.phoneE164)}
              />
            )}
            {canSell && customer.status === 'ACTIVE' && (
              <Button disabled={saleBranches.length === 0} onClick={() => setSaleOpen(true)}>{t('Jual paket')}</Button>
            )}
            {canImpersonate && customer.status === 'ACTIVE' && (
              <Button
                variant="secondary"
                onClick={() => {
                  setImpersonateError('');
                  setImpersonateModalOpen(true);
                }}
                leadingIcon={<LogIn className="size-4 text-dd-forest" />}
              >{t('Login sebagai Pelanggan')}</Button>
            )}
          </div>
        }
        badges={
          <>
            <StatusBadge tone={customer.status === 'ACTIVE' ? 'success' : 'neutral'}>{t('Status Akun:')}{' '}{(customerStatusLabels[customer.status] ? t(customerStatusLabels[customer.status]!) : customer.status).toUpperCase()}
            </StatusBadge>
            <StatusBadge
              tone={customer.verificationStatus === 'APPROVED' ? 'success' : 'warning'}
            >{t('Verifikasi Identitas:')}{' '}
              {(
                verificationStatusLabels[customer.verificationStatus] ? t(verificationStatusLabels[customer.verificationStatus]!) : customer.verificationStatus
              ).toUpperCase()}
            </StatusBadge>
            {customer.stoppedAt && (
              <StatusBadge tone="danger">{t('Berhenti (pengingat nonaktif)')}</StatusBadge>
            )}
            {customer.preferredBranch && (
              <span className="inline-flex items-center gap-1.5 text-xs text-dd-muted">
                <MapPin className="size-3.5 text-dd-forest" aria-hidden="true" />{t('Cabang pilihan:')}{' '}
                <strong className="text-dd-ink">{customer.preferredBranch.name}</strong> (
                {customer.preferredBranch.code})
              </span>
            )}
          </>
        }
      />

      {error && <Feedback kind="error" onDismiss={() => setError('')}>{error}</Feedback>}
      {success && <Feedback kind="status" onDismiss={() => setSuccess('')}>{success}</Feedback>}
      {customer.passwordCredential?.mustChangePassword && (
        <Feedback kind="warning">{t('Pelanggan wajib mengganti password awal sebelum mengakses transaksi bisnis.')}</Feedback>
      )}
      {customer.contactMasked && (
        <Feedback kind="info">{t('Pelanggan ini belum berkaitan dengan cabang Anda (bukan cabang pilihannya dan belum pernah memesan atau membeli di cabang Anda). Kontak dan data pribadinya disamarkan, dan datanya tidak dapat diubah dari akun Anda.')}</Feedback>
      )}
      {!canWriteRole && (
        <Feedback kind="info">{t('Akun Anda hanya dapat melihat data pelanggan. Mengubah profil, status akun, dan status berhenti memerlukan izin pengelolaan pelanggan.')}</Feedback>
      )}

      {/* 2-Column Studio Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Profil, Dokumen Verifikasi Identitas, Keamanan & Pengingat */}
        <div className="lg:col-span-5 space-y-6">
          {/* Card 1: Profil & Data Demografi */}
          <div className="rounded-dd-lg border border-dd-line bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-dd-line/80 pb-3">
              <h2 className="text-base font-bold text-dd-ink flex items-center gap-2">
                <User className="size-5 text-dd-forest" />{t('Profil & Demografi')}</h2>
              {canWrite && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditDrawerOpen(true)}
                  leadingIcon={<Edit3 className="size-3.5" />}
                >{t('Edit profil')}</Button>
              )}
            </div>

            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20 p-3">
                  <span className="text-[13px] font-bold text-dd-muted block">{t('Jenis Kelamin')}</span>
                  <p className="mt-1 font-semibold text-dd-ink">
                    {customer.profile?.gender === 'FEMALE' || customer.profile?.genderCode === 'F'
                      ? t('Perempuan')
                      : customer.profile?.gender === 'MALE' || customer.profile?.genderCode === 'M'
                        ? t('Laki-laki')
                        : '—'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20 p-3">
                  <span className="text-[13px] font-bold text-dd-muted block">{t('Tanggal Lahir')}</span>
                  <p className="mt-1 font-semibold text-dd-ink">
                    {customer.profile?.birthDate
                      ? new Date(customer.profile.birthDate).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta',
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '—'}
                  </p>
                </div>
                <div className="rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20 p-3">
                  <span className="text-[13px] font-bold text-dd-muted block">{t('Cabang Pilihan')}</span>
                  <p className="mt-1 font-semibold text-dd-ink truncate" title={customer.preferredBranch?.name || '—'}>
                    {customer.preferredBranch?.name || '—'}
                  </p>
                </div>
              </div>

              <div className="rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20 p-3">
                <span className="text-[13px] font-bold text-dd-muted flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-dd-forest" />{' '}{t('Alamat Domisili')}</span>
                <p className="mt-1 font-semibold text-dd-ink break-words">{customer.profile?.address || '—'}</p>
              </div>

              <div className="rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20 p-3">
                <span className="text-[13px] font-bold text-dd-muted flex items-center gap-1.5">
                  <Phone className="size-3.5 text-dd-forest" />{' '}{t('Kontak Darurat')}</span>
                <p className="mt-1 font-semibold text-dd-ink">
                  {customer.profile?.emergencyContactName || '—'}
                </p>
                {customer.profile?.emergencyContactPhone && (
                  <p className="text-xs text-dd-forest font-medium mt-0.5">
                    {customer.profile.emergencyContactPhone}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Card 2: Dokumen Verifikasi Identitas */}
          <div className="rounded-dd-lg border border-dd-line bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dd-line/80 pb-3">
              <div>
                <h2 className="text-base font-bold text-dd-ink flex items-center gap-2">
                  <ShieldCheck className="size-5 text-dd-forest" />{t('Foto selfie')}</h2>
                <p className="mt-0.5 text-xs text-dd-muted">{t('Satu-satunya foto identitas (tanpa KTP). Dipakai staf untuk mengenali member di meja check-in; wajib sebelum membeli paket dan booking.')}</p>
              </div>
              <StatusBadge tone={customer.verificationStatus === 'APPROVED' ? 'success' : 'warning'}>
                {verificationStatusLabels[customer.verificationStatus] ? t(verificationStatusLabels[customer.verificationStatus]!) : customer.verificationStatus}
              </StatusBadge>
            </div>

            <div className="grid max-w-sm gap-4">
              <CustomerDocumentCard
                title={t('Foto Selfie Pelanggan')}
                kind="SELFIE"
                doc={selfieDoc}
                onZoom={(title, src) => setZoomImage({ title, src })}
                onUpload={handleUploadDocument}
                onError={(msg) => setError(msg)}
                uploading={uploadingDoc === 'SELFIE'}
                canWrite={canWrite}
                refreshKey={docRefreshKey}
              />
            </div>
          </div>

          {/* Card 3: Keamanan & Status Akun */}
          <div className="rounded-dd-lg border border-dd-line bg-white p-5 space-y-4">
            <div className="border-b border-dd-line/80 pb-3">
              <h2 className="text-base font-bold text-dd-ink flex items-center gap-2">
                <KeyRound className="size-5 text-dd-forest" />{t('Keamanan & Status Akun')}</h2>
            </div>

            {/* Status Akun */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20">
              <div>
                <div className="flex items-center gap-2">
                  <strong className="text-sm font-semibold text-dd-ink">{t('Status Akun')}</strong>
                  <StatusBadge tone={customer.status === 'ACTIVE' ? 'success' : 'warning'}>
                    {customerStatusLabels[customer.status] ? t(customerStatusLabels[customer.status]!) : customer.status}
                  </StatusBadge>
                </div>
                <p className="text-xs text-dd-muted mt-0.5">
                  {customer.status === 'ACTIVE'
                    ? t('Akun aktif dapat masuk portal dan pesan kelas.')
                    : t('Akun dinonaktifkan dari sesi aktif.')}
                </p>
              </div>
              {canWrite && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setStatusModalOpen(true)}
                >{t('Ubah status')}</Button>
              )}
            </div>

            {/* Reminder WhatsApp (Rule #12 & #13) */}
            <div className="space-y-2 p-3 rounded-dd-md border border-dd-line/70 bg-dd-surface-muted/20">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm font-semibold text-dd-ink">{t('Pengingat WhatsApp')}</strong>
                {customer.stoppedAt ? (
                  <StatusBadge tone="danger">{t('Berhenti')}</StatusBadge>
                ) : (
                  <StatusBadge tone="success">{t('Aktif')}</StatusBadge>
                )}
              </div>
              <p className="text-xs text-dd-muted">
                {customer.stoppedAt
                  ? t('Pelanggan ditandai berhenti sejak {tanggal}. Pesan reminder otomatis WhatsApp dinonaktifkan.', { tanggal: new Date(customer.stoppedAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' }) })
                  : t('Pelanggan aktif dalam antrean reminder berkala normal.')}
              </p>
              {canWrite && (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant={customer.stoppedAt ? 'primary' : 'danger'}
                    size="sm"
                    loading={busy}
                    disabled={!canWrite}
                    onClick={toggleStopped}
                  >
                    {customer.stoppedAt ? t('Aktifkan Kembali ke Reminder') : t('Tandai Pelanggan Berhenti')}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Metrik Saldo & Tabbed Activity Tables */}
        <div className="lg:col-span-7 space-y-6">
          {/* Top Metric Cards */}
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-5">
            {cards.map((c) => {
              const Icon = c.icon;
              return (
                <div key={c.label} className="rounded-dd-lg border border-dd-line bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-bold text-dd-muted">{t(c.label)}</span>
                    <Icon className="size-4 text-dd-forest/70" />
                  </div>
                  <strong className="mt-1 block text-2xl font-bold text-dd-ink">{c.value}</strong>
                </div>
              );
            })}
          </div>

          {/* Tabbed Tables (Paket Aktif, Riwayat Order, Riwayat Booking Kelas) */}
          <div className="rounded-dd-lg border border-dd-line bg-white overflow-hidden">
            {/* Table Tabs Header */}
            <div className="flex border-b border-dd-line bg-dd-surface-muted/30 px-6 pt-3 gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('packages')}
                className={`pb-3 px-4 font-semibold text-sm border-b-2 transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'packages'
                    ? 'border-dd-forest text-dd-forest'
                    : 'border-transparent text-dd-muted hover:text-dd-ink'
                }`}
              >
                <Package className="size-4" />{t('Paket & Sesi ({n} aktif)', { n: activePackageCount })}</button>
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`pb-3 px-4 font-semibold text-sm border-b-2 transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'orders'
                    ? 'border-dd-forest text-dd-forest'
                    : 'border-transparent text-dd-muted hover:text-dd-ink'
                }`}
              >
                <CreditCard className="size-4" />{t('Riwayat Order ({n})', { n: customer.purchases.length })}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bookings')}
                className={`pb-3 px-4 font-semibold text-sm border-b-2 transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'bookings'
                    ? 'border-dd-forest text-dd-forest'
                    : 'border-transparent text-dd-muted hover:text-dd-ink'
                }`}
              >
                <Calendar className="size-4" />{t('Riwayat Booking Kelas ({n})', { n: customer.customerBookings.length })}
              </button>
            </div>

            {/* Tab 1: Paket Aktif & Sisa Sesi */}
            {activeTab === 'packages' && (
              <div className="p-6 space-y-6">
                {/* Paket dengan aksinya (ubah tanggal, bekukan, jual perpanjangan, booking kelas) langsung di profil. */}
                <PaketMemberView memberTetap={customer.id} />
                <details className="rounded-dd-lg border border-dd-line">
                  <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-dd-ink">{t('Tabel paket lengkap (termasuk refund dan riwayat)')}</summary>
                  <div className="space-y-6 border-t border-dd-line p-4">
                {(() => {
                  const now = new Date();
                  const activePkgs = customer.customerPackages.filter(
                    (cp) =>
                      cp.status === 'ACTIVE' &&
                      cp.remainingSessions > 0 &&
                      (!cp.expiryAt || new Date(cp.expiryAt) >= now),
                  );
                  const inactivePkgs = customer.customerPackages.filter(
                    (cp) =>
                      cp.status !== 'ACTIVE' ||
                      cp.remainingSessions <= 0 ||
                      (cp.expiryAt && new Date(cp.expiryAt) < now),
                  );

                  return (
                    <>
                      {activePkgs.length === 0 ? (
                        <div className="rounded-dd-md bg-dd-surface-muted/40 p-8 text-center text-sm text-dd-muted">{t('Pelanggan belum memiliki paket aktif saat ini.')}</div>
                      ) : (
                        <DataTable
                          showRowNumbers={false}
                          items={activePkgs}
                          rowKey={(cp) => cp.id}
                          columns={[
                            {
                              id: 'name',
                              header: t('Nama Paket'),
                              cell: (cp) => {
                                const shareable = Boolean(cp.isShareable || cp.package?.isShareable);
                                const memberCount = cp.sharedMembers?.length ?? 0;
                                return (
                                  <div className="space-y-1">
                                    <span className="font-semibold text-dd-ink block">
                                      {cp.package?.name ?? t('Paket Pilates')}
                                    </span>
                                    {shareable && (
                                      <Badge tone="success">{t('Paket Bersama')}{' '}{memberCount > 0 ? t('({n} Anggota)', { n: memberCount }) : t('(0 Anggota)')}
                                      </Badge>
                                    )}
                                  </div>
                                );
                              },
                            },
                            {
                              id: 'total',
                              header: t('Total Sesi'),
                              cell: (cp) => {
                                const base = (cp as any).totalSessions ?? cp.sessionCountSnapshot ?? cp.package?.sessionCount ?? 0;
                                return t('{n} Sesi', { n: Math.max(base, cp.remainingSessions + (cp.usedSessions ?? 0)) });
                              },
                            },
                            {
                              id: 'remaining',
                              header: t('Sisa Sesi'),
                              cell: (cp) => (
                                <span className="inline-flex rounded-full bg-dd-success-soft px-2.5 py-0.5 text-xs font-bold text-dd-forest">
                                  {t('{n} Sesi', { n: cp.remainingSessions })}</span>
                              ),
                            },
                            { id: 'used', header: t('Sesi Digunakan'), cell: (cp) => t('{n} Sesi', { n: cp.usedSessions }) },
                            {
                              id: 'expiry',
                              header: t('Masa Berlaku'),
                              cell: (cp) =>
                                cp.expiryAt
                                  ? t('s.d. {tanggal}', { tanggal: new Date(cp.expiryAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' }) })
                                  : t('Permanen'),
                            },
                            {
                              id: 'status',
                              header: t('Status'),
                              cell: (cp) => (
                                <StatusBadge tone="success">
                                  {statusLabel(cp.status)}
                                </StatusBadge>
                              ),
                            },
                            {
                              id: 'manage',
                              header: t('Tindakan'),
                              cell: (cp) => {
                                const shareable = Boolean(cp.isShareable || cp.package?.isShareable);
                                const memberCount = cp.sharedMembers?.length ?? 0;
                                return (
                                  <div className="flex items-center gap-2">
                                    {shareable && sessionContext?.hasCapability('customer-package:manage') && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        data-testid={`btn-manage-share-${cp.id}`}
                                        onClick={() => setSelectedSharePackage(cp)}
                                      >{t('Anggota Bersama ({n})', { n: memberCount })}
                                      </Button>
                                    )}
                                    {bisaRefundPaket(cp) && (
                                      <ButtonLink
                                        size="sm"
                                        variant="secondary"
                                        href={`/workspace/refunds/baru?paket=${encodeURIComponent(cp.id)}`}
                                      >{t('Refund')}</ButtonLink>
                                    )}
                                    <ButtonLink size="sm" variant="secondary" href={`/ledger/${cp.id}`}>
                                      {sessionContext?.hasCapability('customer-package:manage')
                                        ? t('Kelola')
                                        : t('Riwayat sesi')}
                                    </ButtonLink>
                                  </div>
                                );
                              },
                            },
                          ]}
                          mobileCard={(cp) => {
                            const shareable = Boolean(cp.isShareable || cp.package?.isShareable);
                            const memberCount = cp.sharedMembers?.length ?? 0;
                            return (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-3">
                                  <strong className="text-dd-ink">{cp.package?.name ?? t('Paket Pilates')}</strong>
                                  <StatusBadge tone="success">
                                    {statusLabel(cp.status)}
                                  </StatusBadge>
                                </div>
                                {shareable && (
                                  <Badge tone="success">{t('Paket Bersama')}{' '}{memberCount > 0 ? t('({n} Anggota)', { n: memberCount }) : t('(0 Anggota)')}
                                  </Badge>
                                )}
                                <p className="text-sm text-dd-muted">
                                  {t('Sisa {sisa} dari {total} sesi', { sisa: cp.remainingSessions, total: Math.max((cp as any).totalSessions ?? cp.sessionCountSnapshot ?? cp.package?.sessionCount ?? 0, cp.remainingSessions + (cp.usedSessions ?? 0)) })}{' · '}
                                  {cp.expiryAt
                                    ? t('s.d. {tanggal}', { tanggal: new Date(cp.expiryAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' }) })
                                    : t('Permanen')}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {shareable && sessionContext?.hasCapability('customer-package:manage') && (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => setSelectedSharePackage(cp)}
                                    >{t('Anggota Bersama ({n})', { n: memberCount })}
                                    </Button>
                                  )}
                                  {bisaRefundPaket(cp) && (
                                    <ButtonLink
                                      size="sm"
                                      variant="secondary"
                                      href={`/workspace/refunds/baru?paket=${encodeURIComponent(cp.id)}`}
                                    >{t('Refund')}</ButtonLink>
                                  )}
                                  <ButtonLink size="sm" variant="secondary" href={`/ledger/${cp.id}`}>
                                    {sessionContext?.hasCapability('customer-package:manage')
                                      ? t('Kelola')
                                      : t('Riwayat sesi')}
                                  </ButtonLink>
                                </div>
                              </div>
                            );
                          }}
                        />
                      )}

                      {inactivePkgs.length > 0 && (
                        <div className="border-t border-dd-line/60 pt-6">
                          <h4 className="text-sm font-semibold text-dd-muted mb-3">{t('Paket Selesai / Habis & Kedaluwarsa ({n})', { n: inactivePkgs.length })}
                          </h4>
                          <DataTable
                            showRowNumbers={false}
                            items={inactivePkgs}
                            rowKey={(cp) => cp.id}
                            columns={[
                              {
                                id: 'name',
                                header: t('Nama Paket'),
                                cell: (cp) => (
                                  <span className="text-dd-muted">
                                    {cp.package?.name ?? t('Paket Pilates')}
                                  </span>
                                ),
                              },
                              {
                                id: 'total',
                                header: t('Total Sesi'),
                                cell: (cp) => {
                                  const base = (cp as any).totalSessions ?? cp.sessionCountSnapshot ?? cp.package?.sessionCount ?? 0;
                                  return t('{n} Sesi', { n: Math.max(base, cp.remainingSessions + (cp.usedSessions ?? 0)) });
                                },
                              },
                              {
                                id: 'remaining',
                                header: t('Sisa Sesi'),
                                cell: (cp) => t('{n} Sesi', { n: cp.remainingSessions }),
                              },
                              { id: 'used', header: t('Sesi Digunakan'), cell: (cp) => t('{n} Sesi', { n: cp.usedSessions }) },
                              {
                                id: 'expiry',
                                header: t('Masa Berlaku'),
                                cell: (cp) =>
                                  cp.expiryAt
                                    ? t('s.d. {tanggal}', { tanggal: new Date(cp.expiryAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' }) })
                                    : t('Permanen'),
                              },
                              {
                                id: 'status',
                                header: t('Status'),
                                cell: (cp) => (
                                  <StatusBadge tone="warning">
                                    {statusLabel(cp.status)}
                                  </StatusBadge>
                                ),
                              },
                              {
                                id: 'manage',
                                header: t('Tindakan'),
                                cell: (cp) => (
                                  <ButtonLink size="sm" variant="secondary" href={`/ledger/${cp.id}`}>{t('Riwayat sesi')}</ButtonLink>
                                ),
                              },
                            ]}
                          />
                        </div>
                      )}
                    </>
                  );
                })()}
                  </div>
                </details>
              </div>
            )}

            {/* Tab 2: Riwayat Order & Pembelian */}
            {activeTab === 'orders' && (
              <div className="p-6">
                {customer.purchases.length === 0 ? (
                  <div className="rounded-dd-md bg-dd-surface-muted/40 p-8 text-center text-sm text-dd-muted">{t('Pelanggan belum memiliki riwayat pembelian paket.')}</div>
                ) : (
                  <DataTable
                    showRowNumbers={false}
                    items={customer.purchases}
                    rowKey={(p) => p.id}
                    columns={[
                      {
                        id: 'invoice',
                        header: t('Invoice / Tanggal'),
                        cell: (p) => (
                          <>
                            <strong className="block text-dd-ink">
                              {p.invoiceNumber ?? p.id.slice(0, 8)}
                            </strong>
                            <span className="text-xs text-dd-muted">
                              {new Date(p.submittedAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' })}
                            </span>
                          </>
                        ),
                      },
                      {
                        id: 'package',
                        header: t('Paket'),
                        cell: (p) => (
                          <span className="font-semibold text-dd-ink">
                            {p.packageNameSnapshot ?? t('Paket Pilates')}
                          </span>
                        ),
                      },
                      { id: 'branch', header: t('Cabang'), cell: (p) => p.branchName || '—' },
                      {
                        id: 'amount',
                        header: t('Nominal'),
                        cell: (p) => (
                          <span className="font-semibold text-dd-forest">
                            Rp {(p.payableAmountRpSnapshot ?? 0).toLocaleString('id-ID')}
                          </span>
                        ),
                      },
                      { id: 'method', header: t('Metode'), cell: (p) => p.paymentMethod ?? t('Transfer') },
                      {
                        id: 'status',
                        header: t('Status'),
                        cell: (p) => (
                          <StatusBadge tone={p.status === 'PAID' ? 'success' : 'warning'}>
                            {statusLabel(p.status)}
                          </StatusBadge>
                        ),
                      },
                      {
                        id: 'proof',
                        header: t('Bukti Bayar'),
                        cell: (p) =>
                          p.paymentProofUrl || (bolehKoreksi && p.status === 'PAID') ? (
                            <div className="flex flex-wrap gap-2">
                              {p.paymentProofUrl && (
                                <ButtonLink
                                  variant="secondary"
                                  size="sm"
                                  href={`/workspace/payments/${p.id}`}
                                >{t('Lihat bukti')}</ButtonLink>
                              )}
                              {bolehKoreksi && p.status === 'PAID' && (
                                <ButtonLink
                                  variant="secondary"
                                  size="sm"
                                  href={`/workspace/payments/${p.id}#koreksi-pembelian`}
                                >{t('Void atau pindah')}</ButtonLink>
                              )}
                            </div>
                          ) : (
                            <span className="text-dd-muted">—</span>
                          ),
                      },
                    ]}
                    mobileCard={(p) => (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <strong className="text-dd-ink">{p.invoiceNumber ?? p.id.slice(0, 8)}</strong>
                          <StatusBadge tone={p.status === 'PAID' ? 'success' : 'warning'}>
                            {statusLabel(p.status)}
                          </StatusBadge>
                        </div>
                        <p className="text-sm text-dd-muted">
                          {p.packageNameSnapshot ?? t('Paket Pilates')}{' · '}Rp{' '}
                          {(p.payableAmountRpSnapshot ?? 0).toLocaleString('id-ID')}
                        </p>
                      </div>
                    )}
                  />
                )}
              </div>
            )}

            {/* Tab 3: Riwayat Booking Kelas */}
            {activeTab === 'bookings' && (
              <div className="p-6">
                {customer.customerBookings.length === 0 ? (
                  <div className="rounded-dd-md bg-dd-surface-muted/40 p-8 text-center text-sm text-dd-muted">{t('Pelanggan belum memiliki riwayat pemesanan kelas.')}</div>
                ) : (
                  <DataTable
                    showRowNumbers={false}
                    items={customer.customerBookings}
                    rowKey={(b) => b.id}
                    columns={[
                      {
                        id: 'number',
                        header: t('No. Booking'),
                        cell: (b) => (
                          <span className="font-semibold text-dd-ink">
                            {b.bookingNumber ?? b.id.slice(0, 8)}
                          </span>
                        ),
                      },
                      {
                        id: 'class',
                        header: t('Tipe Kelas'),
                        cell: (b) => b.classTypeName ?? t('Kelas Pilates'),
                      },
                      { id: 'instructor', header: t('Instruktur'), cell: (b) => b.instructorName ?? '—' },
                      {
                        id: 'time',
                        header: t('Waktu Kelas'),
                        cell: (b) =>
                          b.startAt
                            ? `${new Date(b.startAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' })} (${new Date(b.startAt).toLocaleTimeString(localeIntl(bahasa), { hour: '2-digit', minute: '2-digit' })})`
                            : '—',
                      },
                      {
                        id: 'status',
                        header: t('Status Booking'),
                        cell: (b) => (
                          <StatusBadge tone={b.status === 'BOOKED' ? 'success' : 'neutral'}>
                            {statusLabel(b.status)}
                          </StatusBadge>
                        ),
                      },
                      {
                        id: 'attendance',
                        header: t('Kehadiran'),
                        cell: (b) => (
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                              b.attendanceStatus === 'HADIR'
                                ? 'bg-dd-success-soft text-dd-forest'
                                : b.attendanceStatus === 'BATAL'
                                  ? 'bg-dd-danger-soft text-dd-danger'
                                  : 'bg-dd-warning-soft text-dd-warning'
                            }`}
                          >
                            {statusLabel(b.attendanceStatus ?? 'MENUNGGU')}
                          </span>
                        ),
                      },
                    ]}
                    mobileCard={(b) => (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <strong className="text-dd-ink">{b.classTypeName ?? t('Kelas Pilates')}</strong>
                          <StatusBadge tone={b.status === 'BOOKED' ? 'success' : 'neutral'}>
                            {statusLabel(b.status)}
                          </StatusBadge>
                        </div>
                        <p className="text-sm text-dd-muted">
                          {b.bookingNumber ?? b.id.slice(0, 8)} ·{' '}
                          {b.startAt ? new Date(b.startAt).toLocaleDateString(localeIntl(bahasa), { timeZone: 'Asia/Jakarta' }) : '—'} ·{' '}
                          {statusLabel(b.attendanceStatus ?? 'MENUNGGU')}
                        </p>
                      </div>
                    )}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified Edit Profile Drawer */}
      <CustomerEditDrawer
        open={editDrawerOpen}
        onClose={() => setEditDrawerOpen(false)}
        customer={customer}
        branches={(session?.branches ?? []).map((b) => ({ id: b.id, name: b.name }))}
        canWrite={canWrite}
        onSuccess={async (updatedName?: string) => {
          setSuccess(t('Profil pelanggan {nama} berhasil diperbarui.', { nama: updatedName || customer.displayName }));
          setEditDrawerOpen(false);
          await load();
        }}
      />

      {/* Change Status Modal */}
      <Modal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        title={t('Ubah Status Akun Pelanggan')}
        description={t('Menonaktifkan akun mencabut seluruh sesi aktif. Tindakan ini tidak mengubah saldo atau riwayat transaksi.')}
      >
        <form onSubmit={changeStatus} className="space-y-4 py-2">
          <TextInput
            label={customer.status === 'ACTIVE' ? t('Alasan menonaktifkan') : t('Catatan (opsional)')}
            name="reason"
            maxLength={500}
            required={customer.status === 'ACTIVE'}
            minLength={customer.status === 'ACTIVE' ? 3 : undefined}
            placeholder={t('Contoh: Permintaan member')}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-dd-line">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setStatusModalOpen(false)}
            >{t('Batal')}</Button>
            <Button
              type="submit"
              variant={customer.status === 'ACTIVE' ? 'danger' : 'primary'}
              loading={busy}
              disabled={!canWrite}
            >
              {customer.status === 'ACTIVE' ? t('Nonaktifkan Pelanggan') : t('Aktifkan Pelanggan')}
            </Button>
          </div>
        </form>
      </Modal>
      {canSell && saleBranches.length > 0 && (
        <AssistedSaleDrawer
          open={saleOpen}
          branch={saleBranch}
          branches={saleBranches}
          customer={{ id: customer.id, name: customer.displayName }}
          onClose={() => setSaleOpen(false)}
          onRecorded={() => void load()}
        />
      )}

      {/* Reset Password Modal */}
      <Modal
        open={passwordModalOpen}
        title={t('Reset Kata Sandi Pelanggan')}
        description={t('Setel kata sandi baru untuk akun {nama}. Pelanggan dapat langsung login ke portal member menggunakan kata sandi ini.', { nama: customer.displayName })}
        onClose={() => setPasswordModalOpen(false)}
      >
        <form onSubmit={handleResetPassword} className="space-y-4 py-2">
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-dd-ink" htmlFor="new-customer-password">{t('Kata Sandi Baru (Min. 8 karakter)')}</label>
              <button
                type="button"
                onClick={generateRandomPassword}
                className="inline-flex items-center gap-1 text-xs font-semibold text-dd-forest hover:underline cursor-pointer"
              >
                <RefreshCw className="size-3" />{' '}{t('Buat Sandi Acak')}</button>
            </div>
            <div className="relative flex items-center">
              <input
                id="new-customer-password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('Masukkan kata sandi baru atau klik Buat Sandi Acak')}
                minLength={8}
                required
                className="w-full rounded-dd-md border border-dd-line bg-white px-3 py-2 pr-10 text-sm text-dd-ink outline-none focus:border-dd-forest focus:ring-2 focus:ring-dd-forest/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 text-dd-muted hover:text-dd-ink cursor-pointer"
                tabIndex={-1}
                aria-label={showPassword ? t('Sembunyikan password') : t('Lihat password')}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            <p className="text-xs text-dd-muted">{t('Setelah disimpan, kata sandi lama tidak lagi berlaku dan member dapat langsung login dengan sandi baru.')}</p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={passwordBusy}
              onClick={() => setPasswordModalOpen(false)}
            >{t('Batal')}</Button>
            <Button type="submit" loading={passwordBusy} disabled={!newPassword || newPassword.length < 8}>{t('Simpan Kata Sandi')}</Button>
          </div>
        </form>
      </Modal>

      {/* Impersonate Customer Modal */}
      {impersonateModalOpen && (
        <Modal
          open={impersonateModalOpen}
          title={t('Masuk sebagai {nama}', { nama: customer.displayName })}
          description={t('Anda akan masuk ke portal pelanggan sebagai {nama} tanpa kata sandi untuk melihat saldo paket, riwayat sesi, dan data lainnya.', { nama: customer.displayName })}
          onClose={() => {
            if (!impersonateBusy) {
              setImpersonateModalOpen(false);
              setImpersonateError('');
            }
          }}
        >
          <div className="space-y-4 py-2">
            {impersonateError && <Feedback kind="error" onDismiss={() => setImpersonateError('')}>{impersonateError}</Feedback>}
            <p className="text-sm text-dd-muted">{t('Sesi Super Owner di peramban ini akan dialihkan langsung ke tampilan portal pelanggan (Paket Saya).')}</p>
            <div className="flex justify-end gap-2 pt-3 border-t border-dd-line">
              <Button
                type="button"
                variant="secondary"
                disabled={impersonateBusy}
                onClick={() => {
                  setImpersonateModalOpen(false);
                  setImpersonateError('');
                }}
              >{t('Batal')}</Button>
              <Button
                type="button"
                loading={impersonateBusy}
                onClick={async () => {
                  setImpersonateBusy(true);
                  setImpersonateError('');
                  try {
                    await customerClient.impersonate(customer.id);
                    if (typeof sessionStorage !== 'undefined') {
                      sessionStorage.removeItem('dd_active_branch');
                    }
                    setSessionHint();
                    window.location.href = '/account/packages';
                  } catch (cause: any) {
                    setImpersonateError(cause?.message || t('Gagal masuk sebagai pelanggan.'));
                    setImpersonateBusy(false);
                  }
                }}
              >{t('Masuk Sekarang')}</Button>
            </div>
          </div>
        </Modal>
      )}
      {selectedSharePackage && (
        <SharedPackageMembersDialog
          open={Boolean(selectedSharePackage)}
          onClose={() => setSelectedSharePackage(null)}
          customerPackageId={selectedSharePackage.id}
          packageName={selectedSharePackage.package?.name}
          canManage={Boolean(sessionContext?.hasCapability('customer-package:manage'))}
          onChanged={() => {
            void load();
          }}
        />
      )}
    </section>
  );
}
