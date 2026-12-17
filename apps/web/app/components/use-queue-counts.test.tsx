import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQueueCounts } from './use-queue-counts';

const mockContext = vi.hoisted(() => ({
  session: {
    roles: ['FINANCE'] as string[],
    capabilities: ['finance:read', 'ledger:read'] as string[],
  },
  activeBranchId: 'branch-gg',
  tindakan: vi.fn(),
}));

vi.mock('../session-context', () => ({
  useSessionContext: () => ({
    session: mockContext.session,
    activeBranchId: mockContext.activeBranchId,
  }),
}));

vi.mock('@/api-clients/work-queue-client', () => ({
  browserWorkQueueClient: {
    tindakan: (...args: unknown[]) => mockContext.tindakan(...args),
  },
}));

function Probe({ enabled = true }: { enabled?: boolean }) {
  const counts = useQueueCounts(enabled);
  return <span data-testid="counts">{JSON.stringify(counts)}</span>;
}

describe('useQueueCounts', () => {
  beforeEach(() => {
    mockContext.tindakan.mockReset();
    mockContext.activeBranchId = 'branch-gg';
  });

  it('tidak memanggil work-queue/actions untuk Finance cabang hanya baca', async () => {
    mockContext.session = {
      roles: ['FINANCE'],
      capabilities: ['finance:read', 'ledger:read'],
    };
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('counts').textContent).toBe('{}'));
    expect(mockContext.tindakan).not.toHaveBeenCalled();
  });

  it('tidak memanggil work-queue/actions untuk Petugas Check-in', async () => {
    mockContext.session = {
      roles: ['CHECKIN_STAFF'],
      capabilities: ['attendance:desk'],
    };
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('counts').textContent).toBe('{}'));
    expect(mockContext.tindakan).not.toHaveBeenCalled();
  });

  it('memuat ringkasan antrean untuk peran yang memiliki kapabilitas tindakan', async () => {
    mockContext.session = {
      roles: ['FINANCE'],
      capabilities: ['finance:read', 'payment:decide', 'package:read'],
    };
    mockContext.tindakan.mockResolvedValue({
      ringkasan: [
        { jenis: 'TRANSFER', jumlah: 2 },
        { jenis: 'PEMBATALAN', jumlah: 1 },
      ],
    });
    render(<Probe />);
    await screen.findByText('{"TRANSFER":2,"PEMBATALAN":1,"tindakan":3}');
    expect(mockContext.tindakan).toHaveBeenCalledWith({ branchId: 'branch-gg' });
  });
});
