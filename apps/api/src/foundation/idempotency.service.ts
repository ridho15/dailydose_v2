import { Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { tabelOpsionalAda } from './tabel-opsional';

const TABEL = 'kunci_idempotensi';

type Transaction = Prisma.TransactionClient;

export interface StoredResponse {
  status: number;
  body: Prisma.InputJsonValue;
  headers?: Record<string, string>;
}

export interface IdempotentResult extends StoredResponse {
  replay: boolean;
}

export interface IdempotentCommand {
  scope: string;
  key: string;
  payload: unknown;
  ttlMs: number;
  leaseMs: number;
}

import { ConflictException } from '@nestjs/common';

interface CacheEntry {
  response?: StoredResponse;
  requestHash: string;
  inProgress?: boolean;
  expiresAt: number;
  leaseExpiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    command: IdempotentCommand,
    action: (transaction: Transaction) => Promise<StoredResponse>,
  ): Promise<IdempotentResult> {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(command.payload ?? null))
      .digest('hex');

    const cacheKey = `${command.scope}:${command.key}`;
    const cached = memoryCache.get(cacheKey);
    const now = Date.now();

    if (cached) {
      if (cached.inProgress && cached.leaseExpiresAt > now) {
        throw new ConflictException('IDEMPOTENCY_IN_PROGRESS');
      }
      if (cached.requestHash !== requestHash) {
        throw new ConflictException('IDEMPOTENCY_PAYLOAD_MISMATCH');
      }
      if (cached.response && cached.expiresAt > now) {
        return { ...cached.response, replay: true };
      }
    }

    const tahanLama = await tabelOpsionalAda(this.prisma, TABEL);
    const id = createHash('sha256').update(`${command.scope}\n${command.key}`).digest('hex');
    const expiresAt = new Date(now + (command.ttlMs || 300000));

    // Eksekusi aksi dalam Prisma transaction
    const response = await this.prisma.$transaction(async (tx: any) => {
      if (!tahanLama || typeof tx?.$executeRaw !== 'function') return action(tx);
      // Pernyataan pertama transaksi: klaim kunci. Bila permintaan lain dengan kunci yang sama belum selesai,
      // INSERT ini menunggu sampai yang itu commit (lalu terbaca sebagai sudah ada) atau rollback (lalu
      // klaim ini berhasil). Bukan pembacaan biasa, jadi snapshot aksi tetap dibuat sesudahnya.
      const diklaim = await tx.$executeRaw`
        INSERT IGNORE INTO kunci_idempotensi (id, requestHash, status, expiresAt, createdAt)
        VALUES (${id}, ${requestHash}, 'IN_PROGRESS', ${expiresAt}, ${new Date(now)})`;
      if (diklaim === 0) {
        const [row] = await tx.$queryRaw<
          { requestHash: string; status: string; responseStatus: number | null; responseBody: string | null; expiresAt: Date }[]
        >`SELECT requestHash, status, responseStatus, responseBody, expiresAt FROM kunci_idempotensi WHERE id = ${id} FOR UPDATE`;
        if (row && new Date(row.expiresAt).getTime() > now) {
          if (row.requestHash !== requestHash) throw new ConflictException('IDEMPOTENCY_PAYLOAD_MISMATCH');
          if (row.status === 'COMPLETED' && row.responseBody !== null) {
            const tersimpan = JSON.parse(row.responseBody) as { body: Prisma.InputJsonValue; headers?: Record<string, string> };
            return { status: row.responseStatus ?? 200, body: tersimpan.body, headers: tersimpan.headers, __replayed: true };
          }
        }
        // Kunci kedaluwarsa: dipakai ulang sebagai permintaan baru.
        await tx.$executeRaw`
          UPDATE kunci_idempotensi SET requestHash = ${requestHash}, status = 'IN_PROGRESS', responseStatus = NULL,
            responseBody = NULL, expiresAt = ${expiresAt} WHERE id = ${id}`;
      }
      const hasil = await action(tx);
      // Disimpan di transaksi yang sama: bila aksi gagal, kuncinya ikut batal dan permintaan boleh diulang.
      await tx.$executeRaw`
        UPDATE kunci_idempotensi SET status = 'COMPLETED', responseStatus = ${hasil.status},
          responseBody = ${JSON.stringify({ body: hasil.body ?? null, headers: hasil.headers })} WHERE id = ${id}`;
      return hasil;
    }, { maxWait: 15000, timeout: 30000 });

    if (tahanLama && typeof this.prisma.$executeRaw === 'function' && Math.random() < 0.01) {
      // Membersihkan kunci lama sesekali, di luar transaksi aksi.
      await this.prisma.$executeRaw`DELETE FROM kunci_idempotensi WHERE expiresAt < ${new Date()} LIMIT 500`.catch(
        () => undefined,
      );
    }

    if ((response as any)?.__replayed) {
      const { __replayed, ...rest } = response as any;
      return { ...rest, replay: true };
    }

    // Simpan ke memori cache sementara sesuai TTL
    memoryCache.set(cacheKey, {
      response,
      requestHash,
      inProgress: false,
      expiresAt: now + (command.ttlMs || 300000),
      leaseExpiresAt: now + (command.leaseMs || 60000),
    });

    // Batasi ukuran cache in-memory agar hemat RAM
    if (memoryCache.size > 1000) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey) memoryCache.delete(oldestKey);
    }

    return { ...response, replay: false };
  }
}

export type TransactionalClient = Transaction | PrismaClient;
