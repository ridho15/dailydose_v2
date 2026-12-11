import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RateLimitService } from '../identity/rate-limit.service';
import { Public } from '../identity/route-access';
import { ApiProblem, digest, safeEqual } from '../identity/security';
import { AgentApprovalsService, agentApprovalConfig, type PerintahKeputusan } from './agent-approvals.service';

type AgentRequest = Request & { correlationId?: string };

const KODE = /^[A-Za-z0-9_.-]{1,40}$/u;
const KOLOM_SETUJU = new Set(['note', 'approvedBy', 'code', 'expectedVersion']);
const KOLOM_TOLAK = new Set(['reason', 'approvedBy', 'code', 'expectedVersion', 'reasonCode']);

function gagal(field: string, issue: string): never {
  throw new ApiProblem('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field, issue }]);
}

function teks(nilai: unknown, field: string, maks: number, wajib: boolean): string | null {
  if (nilai === undefined || nilai === null || (typeof nilai === 'string' && !nilai.trim())) {
    if (wajib) gagal(field, 'REQUIRED');
    return null;
  }
  if (typeof nilai !== 'string') gagal(field, 'INVALID');
  const bersih = nilai.trim();
  if (bersih.length > maks) gagal(field, 'TOO_LONG');
  return bersih;
}

/** Validasi badan approve/reject; kolom yang tidak dikenal ditolak. */
export function bacaPerintah(body: unknown, keputusan: 'approve' | 'reject'): PerintahKeputusan {
  if (!body || typeof body !== 'object' || Array.isArray(body)) gagal('body', 'INVALID');
  const b = body as Record<string, unknown>;
  const boleh = keputusan === 'approve' ? KOLOM_SETUJU : KOLOM_TOLAK;
  const asing = Object.keys(b).find((k) => !boleh.has(k));
  if (asing) gagal(asing, 'UNKNOWN_FIELD');
  const approvedBy = teks(b.approvedBy, 'approvedBy', 80, true)!;
  const code = teks(b.code, 'code', 40, true)!;
  if (!KODE.test(code)) gagal('code', 'INVALID');
  const text =
    keputusan === 'approve' ? teks(b.note, 'note', 500, false) : teks(b.reason, 'reason', 500, true);
  let expectedVersion: string | undefined;
  if (b.expectedVersion !== undefined && b.expectedVersion !== null) {
    if (typeof b.expectedVersion !== 'string' || !/^[0-9a-f]{1,64}$/u.test(b.expectedVersion))
      gagal('expectedVersion', 'INVALID');
    expectedVersion = b.expectedVersion;
  }
  const reasonCode = keputusan === 'reject' ? (teks(b.reasonCode, 'reasonCode', 40, false) ?? undefined) : undefined;
  return { approvedBy, code, text, expectedVersion, reasonCode };
}

/**
 * Endpoint agen Lorium (LRMagent). `@Public()` hanya melewati login sesi: setiap handler memeriksa
 * token `AGENT_APPROVAL_TOKEN` sendiri. Token itu bukan sesi, jadi tidak berlaku di rute lain.
 * Saat token/akun pemilik belum diatur, semua rute menjawab 404.
 */
@Public()
@Controller('agent/approvals')
export class AgentApprovalsController {
  constructor(
    private readonly approvals: AgentApprovalsService,
    private readonly rateLimit: RateLimitService,
  ) {}

  private async izinkan(request: AgentRequest, scope: 'READ' | 'DECIDE') {
    const config = agentApprovalConfig();
    if (!config) throw new ApiProblem('NOT_FOUND', HttpStatus.NOT_FOUND);
    const bearer = /^Bearer (\S+)$/u.exec(request.header('authorization') ?? '')?.[1];
    if (!bearer || !safeEqual(bearer, config.token)) {
      // Percobaan token salah dibatasi per alamat; melewati batas dijawab 429.
      await this.rateLimit.consume('AGENT_APPROVAL_AUTH_FAIL', digest(request.ip ?? 'unknown'), 10, 900);
      throw new ApiProblem('AUTHENTICATION_REQUIRED', HttpStatus.UNAUTHORIZED);
    }
    await this.rateLimit.consume(`AGENT_APPROVAL_${scope}`, 'lorium', scope === 'READ' ? 120 : 30, 60);
    return this.approvals.aktor(config.actorUserId);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() request: AgentRequest, @Query('status') status?: string) {
    const principal = await this.izinkan(request, 'READ');
    if (status !== undefined && status !== 'pending') gagal('status', 'UNSUPPORTED');
    return this.approvals.daftar(principal);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() request: AgentRequest, @Param('id') id: string) {
    const principal = await this.izinkan(request, 'READ');
    return this.approvals.detail(principal, id);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async approve(@Req() request: AgentRequest, @Param('id') id: string, @Body() body: unknown) {
    const principal = await this.izinkan(request, 'DECIDE');
    const perintah = bacaPerintah(body, 'approve');
    return this.approvals.putuskan(principal, id, 'approve', perintah, request.correlationId ?? 'unknown');
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async reject(@Req() request: AgentRequest, @Param('id') id: string, @Body() body: unknown) {
    const principal = await this.izinkan(request, 'DECIDE');
    const perintah = bacaPerintah(body, 'reject');
    return this.approvals.putuskan(principal, id, 'reject', perintah, request.correlationId ?? 'unknown');
  }
}
