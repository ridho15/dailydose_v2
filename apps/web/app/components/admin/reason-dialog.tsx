'use client';

import { useEffect, useState } from 'react';
import { Button } from '../actions';
import { Modal } from '../app-feedback';
import { Textarea } from '../forms';
import { useBahasa } from '../../lib/bahasa';

/**
 * Dialog konfirmasi dengan alasan (wajib, atau opsional bila `optional`) untuk aksi staf yang tercatat (batalkan booking, bekukan paket, …).
 * Alasan dibersihkan spasinya dan dibatasi panjangnya; tombol konfirmasi aktif setelah `minLength` terpenuhi.
 */
export function ReasonDialog({
  open,
  title,
  description,
  label = 'Alasan',
  confirmLabel,
  tone = 'primary',
  minLength = 3,
  maxLength = 200,
  optional = false,
  busy = false,
  error,
  onCancel,
  onConfirm,
  confirmDisabled = false,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  label?: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  minLength?: number;
  maxLength?: number;
  /** Alasan boleh dikosongkan; bila diisi tetap minimal `minLength` karakter. */
  optional?: boolean;
  busy?: boolean;
  error?: string;
  onCancel(): void;
  onConfirm(reason: string): void;
  /** Mematikan tombol konfirmasi, mis. saat aksinya terbukti tidak aman. */
  confirmDisabled?: boolean;
  /** Isian tambahan di atas alasan (mis. jumlah hari perpanjangan). */
  children?: React.ReactNode;
}) {
  const { t } = useBahasa();
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const trimmed = reason.trim();
  const valid = optional && trimmed.length === 0
    ? true
    : trimmed.length >= minLength && trimmed.length <= maxLength;

  return (
    <Modal
      open={open}
      title={title}
      description={description}
      busy={busy}
      onClose={onCancel}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
            {t('Batal')}
          </Button>
          <Button
            type="button"
            variant={tone === 'danger' ? 'danger' : 'primary'}
            disabled={!valid || busy || confirmDisabled}
            loading={busy}
            onClick={() => onConfirm(trimmed)}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        {children}
        <Textarea
          label={optional ? t('{label} (opsional)', { label: t(label) }) : t(label)}
          value={reason}
          maxLength={maxLength}
          placeholder={
            optional
              ? t('Boleh dikosongkan; bila diisi minimal {min} karakter', { min: minLength })
              : t('Minimal {min} karakter', { min: minLength })
          }
          onChange={(event) => setReason(event.target.value)}
          description={t('{jumlah}/{maks} karakter. Alasan tersimpan pada catatan.', {
            jumlah: trimmed.length,
            maks: maxLength,
          })}
        />
        {error && (
          <p role="alert" className="text-sm text-dd-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
