import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppFeedbackProvider } from '@/components/app-feedback';
import type { ClassSlotClient, RiwayatKelasItem } from '@/api-clients/class-slot-client';
import { ClassHistoryView } from './class-history-view';

let mockRoles: string[] = ['SUPER_OWNER'];

vi.mock('../../../session-context', () => ({
  useSessionContext: () => ({
    session: {
      id: 'user-1',
      roles: mockRoles,
      capabilities: ['class-slot:read', 'class-slot:manage', 'attendance:manage'],
      branches: [{ id: 'branch-1', code: 'DD-PIK2', name: 'Daily Dose PIK2', timezone: 'Asia/Jakarta' }],
    },
    activeBranch: { id: 'branch-1', code: 'DD-PIK2', name: 'Daily Dose PIK2', timezone: 'Asia/Jakarta' },
    hasCapability: () => true,
  }),
}));

const sampleItem: RiwayatKelasItem = {
  id: 'slot-hist-1',
  branchId: 'branch-1',
  branchName: 'Daily Dose PIK2',
  timezone: 'Asia/Jakarta',
  classTypeName: 'Reformer Basic',
  instructorId: 'inst-1',
  instructorName: 'Lucia',
  startAt: '2026-12-28T02:00:00.000Z',
  endAt: '2026-12-28T03:00:00.000Z',
  status: 'COMPLETED',
  version: 5,
  capacity: 6,
  attendedCount: 2,
  noShowCount: 1,
  bookedCount: 0,
  cancelledCount: 0,
  instructorAttendance: { checkedInAt: '2026-12-28T01:55:00.000Z', method: 'QR_SCAN' },
};

function makeClient(cancelImpl = vi.fn().mockResolvedValue({ ...sampleItem, status: 'CANCELLED', sessionsRestored: 3 })) {
  const client = {
    riwayat: vi.fn().mockResolvedValue({ items: [sampleItem], truncated: false }),
    cancel: cancelImpl,
    completionControl: vi.fn(),
    complete: vi.fn(),
    verifyInstructorAttendance: vi.fn(),
  } as unknown as ClassSlotClient;
  return { client, cancel: cancelImpl };
}

describe('ClassHistoryView Super Admin cancellation', () => {
  beforeEach(() => {
    mockRoles = ['SUPER_OWNER'];
  });

  it('hides Batalkan button for non-Super Admin roles', async () => {
    mockRoles = ['ADMIN'];
    const { client } = makeClient();
    render(
      <AppFeedbackProvider>
        <ClassHistoryView client={client} initialNow={new Date('2026-12-29T05:00:00Z')} />
      </AppFeedbackProvider>,
    );

    expect(await screen.findByText('Reformer Basic')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Batalkan' })).not.toBeInTheDocument();
  });

  it('lets Super Admin cancel a COMPLETED class, handles paid payroll warning, and allows explicit override', async () => {
    const user = userEvent.setup();
    const cancelMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('paid'), { code: 'CLASS_CANCEL_PAYROLL_ALREADY_PAID' }))
      .mockResolvedValueOnce({ ...sampleItem, status: 'CANCELLED', sessionsRestored: 3 });
    const { client } = makeClient(cancelMock);

    render(
      <AppFeedbackProvider>
        <ClassHistoryView client={client} initialNow={new Date('2026-12-29T05:00:00Z')} />
      </AppFeedbackProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Batalkan' }));
    const dialog = await screen.findByRole('dialog', { name: /Batalkan kelas yang sudah selesai/i });

    expect(within(dialog).getByRole('checkbox', { name: /Kirim notifikasi WhatsApp/i })).not.toBeChecked();
    await user.selectOptions(within(dialog).getByLabelText('Alasan pembatalan'), 'OTHER_REVIEW_REQUIRED');
    await user.type(within(dialog).getByLabelText(/Jelaskan alasan pembatalan/i), 'Kelas batal karena salah jadwal');
    await user.click(within(dialog).getByRole('button', { name: 'Ya, batalkan kelas' }));

    expect(await within(dialog).findByText(/Honor instruktur untuk bulan kelas ini sudah tercatat dibayar/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Ya, batalkan kelas' })).toBeDisabled();

    await user.click(within(dialog).getByRole('checkbox', { name: /Tetap batalkan jika honor instruktur bulan ini sudah dibayar/i }));
    await user.click(within(dialog).getByRole('button', { name: 'Ya, batalkan kelas' }));

    expect(cancelMock).toHaveBeenNthCalledWith(1, 'slot-hist-1', 'OTHER_REVIEW_REQUIRED', 5, 'Kelas batal karena salah jadwal', { notifyParticipants: false });
    expect(cancelMock).toHaveBeenNthCalledWith(2, 'slot-hist-1', 'OTHER_REVIEW_REQUIRED', 5, 'Kelas batal karena salah jadwal', { notifyParticipants: false, overridePaidPayroll: true });
  });
});
