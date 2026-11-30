'use client';

import { useState, type ReactNode } from 'react';
import { useAppFeedback } from '../components/app-feedback';
import type { ActionMenuItem } from '../components/admin/admin-ui';
import { LifecycleDialog, type LifecycleAction } from '../components/admin/lifecycle-dialog';
import { lifecycleFailureMessage } from '../api-clients/lifecycle-client';
import { browserVoucherClient, type VoucherRecord } from '@/api-clients/voucher-client';
import { tr } from '../lib/bahasa';

type Target = Pick<VoucherRecord, 'id' | 'code' | 'name' | 'status' | 'version'>;

/**
 * Jeda / Arsipkan / Hapus voucher, dipakai bersama oleh daftar dan halaman detail.
 * Jeda = sementara; Arsip = permanen dan tersembunyi; Hapus hanya bila belum pernah dipakai (server yang menentukan).
 */
export function useVoucherLifecycle(
  onChanged: (action: LifecycleAction | 'activate', updated?: VoucherRecord) => void | Promise<void>,
) {
  const feedback = useAppFeedback();
  const [target, setTarget] = useState<{ voucher: Target; action: LifecycleAction } | null>(null);

  const activate = async (voucher: Target) => {
    const accepted = await feedback.confirm({
      tone: 'warning',
      title: voucher.status === 'ARCHIVED'
        ? tr('Buka arsip dan aktifkan voucher {code}?', { code: voucher.code })
        : tr('Aktifkan voucher {code}?', { code: voucher.code }),
      message: tr('Voucher "{name}" akan dapat digunakan pelanggan sesuai kuota dan periode.', { name: voucher.name }),
      confirmLabel: tr('Aktifkan'),
    });
    if (!accepted) return;
    try {
      const updated = await browserVoucherClient.transition(voucher.id, 'activate', voucher.version);
      feedback.showToast({ tone: 'success', title: tr('Voucher berhasil diaktifkan') });
      await onChanged('activate', updated);
    } catch (failure) {
      feedback.showAlert({
        tone: 'danger',
        title: tr('Gagal mengaktifkan voucher'),
        message: await lifecycleFailureMessage(failure),
      });
    }
  };

  const open = (voucher: Target, action: LifecycleAction) => setTarget({ voucher, action });

  const items = (voucher: Target): ActionMenuItem[] => [
    {
      id: 'pause',
      label: tr('Jeda'),
      hidden: voucher.status !== 'ACTIVE',
      onClick: () => open(voucher, 'deactivate'),
    },
    {
      id: 'activate',
      label: voucher.status === 'ARCHIVED' ? tr('Buka arsip & aktifkan') : tr('Aktifkan'),
      tone: 'success',
      hidden: !['PAUSED', 'DRAFT', 'ARCHIVED'].includes(voucher.status),
      onClick: () => void activate(voucher),
    },
    {
      id: 'archive',
      label: tr('Arsipkan'),
      hidden: voucher.status === 'ARCHIVED',
      onClick: () => open(voucher, 'archive'),
    },
    {
      id: 'delete',
      label: tr('Hapus'),
      tone: 'danger',
      divider: true,
      onClick: () => open(voucher, 'delete'),
    },
  ];

  const dialog: ReactNode = (
    <LifecycleDialog
      request={
        target
          ? { kind: 'voucher', id: target.voucher.id, name: target.voucher.code, action: target.action }
          : null
      }
      deactivate={(reason) =>
        browserVoucherClient.transition(target!.voucher.id, 'pause', target!.voucher.version, reason)
      }
      archive={(reason) =>
        browserVoucherClient.transition(target!.voucher.id, 'archive', target!.voucher.version, reason)
      }
      onClose={() => setTarget(null)}
      onDone={async (message) => {
        const action = target!.action;
        setTarget(null);
        feedback.showToast({
          tone: 'success',
          title: action === 'delete' ? tr('Voucher dihapus') : tr('Status voucher diperbarui'),
          message,
        });
        await onChanged(action);
      }}
    />
  );

  return { items, activate, open, dialog };
}
