'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mail, Phone, Trash2, UserPlus, Users } from 'lucide-react';
import { Button } from './actions';
import { AlertBanner, Modal, useOptionalAppFeedback } from './app-feedback';
import { SelectInput, TextInput } from './forms';
import { Badge } from './admin/admin-ui';
import {
  addPackageMember,
  listPackageMembers,
  packageActionFailure,
  removePackageMember,
  type SharedPackageMember,
} from '@/api-clients/ledger-client';
import { customerClient, type CustomerSummary } from '../customers/customer-client';
import { useBahasa } from '../lib/bahasa';

const RELATIONSHIP_OPTIONS = [
  { value: 'FAMILY', label: 'Keluarga' },
  { value: 'FRIEND', label: 'Teman / Rekan' },
  { value: 'SPOUSE', label: 'Pasangan (Suami / Istri)' },
  { value: 'CHILD', label: 'Anak' },
  { value: 'OTHER', label: 'Lainnya' },
];

export function SharedPackageMembersDialog({
  open,
  onClose,
  customerPackageId,
  packageName,
  canManage = false,
  onChanged,
  searchCustomers = (q: string) => customerClient.list({ q, status: "ACTIVE" }),
}: {
  open: boolean;
  onClose(): void;
  customerPackageId: string;
  packageName?: string;
  canManage?: boolean;
  onChanged?: () => void;
  searchCustomers?: (query: string) => Promise<{ items: CustomerSummary[] }>;
}) {
  const { t } = useBahasa();
  const feedback = useOptionalAppFeedback();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [members, setMembers] = useState<SharedPackageMember[]>([]);
  const [owner, setOwner] = useState<{
    id?: string;
    displayName: string;
    phoneMasked: string | null;
    activeBookings?: number;
    attendedSessions?: number;
  } | null>(null);

  // Form self-service tambah member
  const [identifier, setIdentifier] = useState('');
  const [relationship, setRelationship] = useState('FRIEND');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [suggestions, setSuggestions] = useState<CustomerSummary[]>([]);

  const load = useCallback(async () => {
    if (!open || !customerPackageId) return;
    setLoading(true);
    setError('');
    try {
      const res = await listPackageMembers(customerPackageId);
      setMembers(res.members ?? []);
      setOwner(res.owner ? { ...res.owner, id: (res.owner as any).id } : null);
    } catch (cause) {
      setError(packageActionFailure(cause));
    } finally {
      setLoading(false);
    }
  }, [customerPackageId, open]);

  useEffect(() => {
    if (open) {
      void load();
      setIdentifier('');
      setError('');
      setSelectedCustomer(null);
      setSuggestions([]);
    }
  }, [load, open]);

  useEffect(() => {
    if (!canManage || !identifier.trim() || selectedCustomer || identifier.includes('@')) {
      setSuggestions([]);
      return;
    }
    const clean = identifier.trim();
    if (clean.length < 2 || clean.replace(/\D/g, '').length >= 8) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await searchCustomers(clean);
        if (active) {
          const list = (res?.items ?? []).filter((c) => c.id !== owner?.id);
          setSuggestions(list.slice(0, 5));
        }
      } catch {
        if (active) setSuggestions([]);
      }
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [canManage, identifier, owner?.id, selectedCustomer]);

  const handleAddMember = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanId = identifier.trim();
    if (!cleanId) {
      setError(t('Masukkan email atau nomor WhatsApp teman yang ingin diundang.'));
      return;
    }

    if (selectedCustomer) {
      if (owner && selectedCustomer.id === owner.id) {
        setError(t('Pemilik paket ({nama}) sudah otomatis memiliki akses dan tidak perlu didaftarkan sebagai anggota tambahan.', { nama: owner.displayName }));
        return;
      }
      if (members.some((m) => m.userId === selectedCustomer.id)) {
        setError(t('{nama} sudah terdaftar sebagai anggota di paket ini.', { nama: selectedCustomer.displayName }));
        return;
      }
    } else {
      if (owner && cleanId.toLowerCase() === owner.displayName.toLowerCase()) {
        setError(t('Pemilik paket ({nama}) sudah otomatis memiliki akses dan tidak perlu didaftarkan sebagai anggota tambahan.', { nama: owner.displayName }));
        return;
      }
      const hasDigits = cleanId.replace(/\D/g, "").length >= 6;
      const isEmail = cleanId.includes("@");
      if (!isEmail && !hasDigits) {
        setError(t('Masukkan nomor WhatsApp (contoh: 08123456789) atau email anggota, bukan nama.'));
        return;
      }
    }

    setBusy(true);
    setError('');
    try {
      const added = await addPackageMember(customerPackageId, {
        userId: selectedCustomer?.id,
        identifier: selectedCustomer ? (selectedCustomer.phoneE164 || selectedCustomer.email || selectedCustomer.displayName) : cleanId,
        relationship,
      });
      feedback?.showToast({
        tone: 'success',
        title: t('Anggota Berhasil Ditambahkan'),
        message: t('{nama} telah ditambahkan ke paket bersama.', { nama: added.displayName }),
      });
      setIdentifier('');
      setSelectedCustomer(null);
      await load();
      onChanged?.();
    } catch (cause) {
      setError(t(packageActionFailure(cause)));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (member: SharedPackageMember) => {
    const accepted = feedback
      ? await feedback.confirm({
          tone: 'danger',
          title: t('Hapus anggota bersama?'),
          message: t('{nama} tidak akan dapat lagi menggunakan sisa sesi dari paket ini.', { nama: member.displayName }),
          confirmLabel: t('Hapus anggota'),
        })
      : false;
    if (!accepted) return;

    setBusy(true);
    setError('');
    try {
      await removePackageMember(customerPackageId, member.userId);
      feedback?.showToast({
        tone: 'success',
        title: t('Anggota dihapus'),
        message: t('{nama} telah dihapus dari paket bersama.', { nama: member.displayName }),
      });
      await load();
      onChanged?.();
    } catch (cause) {
      setError(t(packageActionFailure(cause)));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const isLimitReached = members.length >= 4;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Kelola Anggota Paket Bersama')}
      description={packageName ? t('Paket: {nama}', { nama: packageName }) : t('Daftar pengguna bersama kuota paket')}
      className="max-w-xl"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('Tutup')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        {error && <AlertBanner tone="danger" title={t('Terjadi kendala')} message={t(error)} />}

        <div className="rounded-dd-sm border border-dd-forest/20 bg-dd-forest/5 p-3 text-xs text-dd-forest">
          <strong>{t('Self-Service Paket Bersama (Family / Duet):')}</strong>{' '}
          {t('Sisa sesi kuota paket ini dipakai bersama. Setiap anggota yang terdaftar sah dapat memesan kelas, dan sisa sesi akan berkurang saat booking atau dihadiri.')}
        </div>

        {owner && (
          <div className="flex items-center justify-between rounded-dd-sm border border-dd-line bg-dd-surface-muted/30 p-3">
            <div>
              <p className="text-xs font-bold text-dd-muted uppercase tracking-wider">{t('Pemilik Utama')}</p>
              <p className="text-sm font-semibold text-dd-ink">{owner.displayName}</p>
              {owner.phoneMasked && <p className="text-xs text-dd-muted">{owner.phoneMasked}</p>}
              {owner.attendedSessions !== undefined && (
                <p className="mt-1 text-xs text-dd-forest font-medium">
                  {t('{n} sesi terpakai · {aktif} booking aktif', { n: owner.attendedSessions, aktif: owner.activeBookings ?? 0 })}
                </p>
              )}
            </div>
            <Badge tone="success">{t('Pemilik')}</Badge>
          </div>
        )}
        {owner && (
          <p className="-mt-2 text-xs text-dd-muted italic">
            {t('* Pemilik Utama sudah otomatis memiliki akses ke kuota sesi dan tidak perlu dimasukkan ulang ke anggota tambahan.')}
          </p>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-dd-ink flex items-center gap-1.5">
              <Users className="size-4 text-dd-forest" />
              {t('Anggota Tambahan ({n}/4)', { n: members.length })}
            </h3>
          </div>

          {loading ? (
            <p className="text-sm text-dd-muted py-2">{t('Memuat daftar anggota…')}</p>
          ) : members.length === 0 ? (
            <div className="rounded-dd-sm border border-dashed border-dd-line p-4 text-center text-xs text-dd-muted">
              {t('Belum ada anggota bersama yang didaftarkan pada paket ini.')}
            </div>
          ) : (
            <ul className="divide-y divide-dd-line rounded-dd-sm border border-dd-line">
              {members.map((member) => (
                <li key={member.id} className="flex items-center justify-between p-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-sm text-dd-ink">{member.displayName}</strong>
                      <Badge tone="neutral">
                        {t(RELATIONSHIP_OPTIONS.find((opt) => opt.value === member.relationship)?.label ?? member.relationship)}
                      </Badge>
                    </div>
                    {member.phoneMasked && (
                      <p className="text-xs text-dd-muted mt-0.5">{member.phoneMasked}</p>
                    )}
                    {member.attendedSessions !== undefined && (
                      <p className="mt-1 text-xs text-dd-forest font-medium">
                        {t('{n} sesi terpakai · {aktif} booking aktif', { n: member.attendedSessions, aktif: member.activeBookings ?? 0 })}
                      </p>
                    )}
                  </div>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      className="text-dd-danger hover:bg-dd-danger/10"
                      onClick={() => void handleRemoveMember(member)}
                      aria-label={t('Hapus {nama}', { nama: member.displayName })}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {canManage && (
          <div className="mt-2">
            {isLimitReached ? (
              <div className="rounded-dd-sm border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <strong>{t('Batas Kuota Tercapai:')}</strong>{' '}
                {t('Paket bersama ini telah mencapai kuota maksimal 4 anggota tambahan. Hapus anggota lama terlebih dahulu jika ingin mengundang teman baru.')}
              </div>
            ) : (
              <form onSubmit={handleAddMember} className="grid gap-3 rounded-dd-md border border-dd-line p-3">
                <legend className="px-1 text-sm font-semibold flex items-center gap-1.5">
                  <UserPlus className="size-4 text-dd-forest" />
                  {t('Undang Teman / Tambah Anggota (Self-Service)')}
                </legend>

                <div className="relative">
                  <TextInput
                    label={canManage ? t('Cari Nama Member, Nomor WhatsApp, atau Email') : t('Email atau Nomor WhatsApp Teman')}
                    placeholder={canManage ? t('Ketik nama pelanggan (mis. Valerie) atau 0812...') : t('Contoh: teman@gmail.com atau 081234567890')}
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (selectedCustomer) setSelectedCustomer(null);
                    }}
                    disabled={busy}
                    data-testid="input-member-identifier"
                    required
                  />
                  {selectedCustomer && (
                    <div className="mt-1 flex items-center justify-between rounded-dd-sm border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800">
                      <span>
                        {t('Member dipilih:')} <strong>{selectedCustomer.displayName}</strong> ({selectedCustomer.phoneE164 || selectedCustomer.email || t('Akun Terdaftar')})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(null);
                          setIdentifier("");
                        }}
                        className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900"
                      >
                        {t('Ganti')}
                      </button>
                    </div>
                  )}
                  {suggestions.length > 0 && !selectedCustomer && (
                    <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-dd-sm border border-dd-line bg-white py-1 shadow-md">
                      {suggestions.map((cust) => (
                        <li
                          key={cust.id}
                          className="cursor-pointer px-3 py-2 text-xs hover:bg-dd-surface-muted transition"
                          onClick={() => {
                            setSelectedCustomer(cust);
                            setIdentifier(cust.displayName);
                            setSuggestions([]);
                          }}
                        >
                          <div className="font-semibold text-dd-ink">{cust.displayName}</div>
                          <div className="text-[11px] text-dd-muted">
                            {[cust.phoneE164, cust.email].filter(Boolean).join(" · ") || t('Pelanggan Terdaftar')}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <SelectInput
                  label={t('Hubungan / Relasi')}
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  disabled={busy}
                  data-testid="select-member-relationship"
                >
                  {RELATIONSHIP_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {t(opt.label)}
                    </option>
                  ))}
                </SelectInput>

                <p className="text-xs text-dd-muted">
                  {t('Pastikan teman yang diundang sudah terdaftar di Daily Dose. Kuota sesi paket akan langsung dapat digunakan olehnya untuk reservasi kelas.')}
                </p>

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={busy || !identifier.trim()}
                    loading={busy}
                    data-testid="btn-add-member"
                  >
                    {t('Undang / Tambah Anggota')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
