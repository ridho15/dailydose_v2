import { Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { SelfService } from '../identity/route-access';
import { PrismaService } from '../database/prisma.service';
import { cakupanInstrukturMember } from '../packages/instruktur-paket';
import { PublicScheduleQueryService } from './public-schedule-query.service';

/**
 * Jadwal kelas untuk akun yang login. Isinya sama dengan katalog jadwal publik, tetapi member yang
 * semua paket aktifnya khusus instruktur tertentu hanya melihat kelas instruktur tersebut.
 * Wajib login; data paket yang dibaca selalu milik `principal.userId`.
 */
@Controller('me/class-schedule')
@UseGuards(AuthGuard)
export class JadwalMemberController {
  constructor(
    private readonly schedules: PublicScheduleQueryService,
    private readonly db: PrismaService,
  ) {}

  @SelfService()
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Req() request: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('until') until?: string,
  ) {
    const cakupan = await cakupanInstrukturMember(this.db, request.principal.userId);
    const hasil = await this.schedules.list({
      branchId,
      from,
      until,
      ...(cakupan ? { instrukturIds: cakupan.map((i) => i.id) } : {}),
    });
    return { ...hasil, instructorScope: cakupan ? cakupan.map((i) => i.displayName) : null };
  }
}
