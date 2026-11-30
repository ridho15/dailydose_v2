import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { SelfService } from '../identity/route-access';
import { SosialMemberService } from './sosial-member.service';

/**
 * Teman dan chat member. Rute `me/social/*` hanya untuk member sendiri (service mewajibkan
 * `customer:self` dan membatasi ke `principal.userId`); laporan untuk staf memakai
 * `member-report:manage` dengan cakupan cabang.
 */
@Controller()
@UseGuards(AuthGuard)
export class SosialMemberController {
  constructor(private readonly sosial: SosialMemberService) {}

  @SelfService()
  @Get('me/social')
  ringkasan(@Req() req: AuthenticatedRequest) {
    return this.sosial.ringkasan(req.principal);
  }

  @SelfService()
  @Get('me/social/unread')
  jumlahBaru(@Req() req: AuthenticatedRequest) {
    return this.sosial.jumlahBaru(req.principal);
  }

  @SelfService()
  @Post('me/social/visibility')
  aturTampil(@Req() req: AuthenticatedRequest, @Body() body: { tampil?: unknown }) {
    return this.sosial.aturTampil(req.principal, body ?? {});
  }

  @SelfService()
  @Post('me/social/members/:id/request')
  ajak(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.ajak(req.principal, id);
  }

  @SelfService()
  @Post('me/social/requests/:id/accept')
  terima(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.terima(req.principal, id);
  }

  @SelfService()
  @Post('me/social/requests/:id/decline')
  tolak(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.tolak(req.principal, id);
  }

  @SelfService()
  @Delete('me/social/requests/:id')
  batal(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.batal(req.principal, id);
  }

  @SelfService()
  @Delete('me/social/friends/:id')
  hapusTeman(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.hapusTeman(req.principal, id);
  }

  @SelfService()
  @Post('me/social/members/:id/block')
  blokir(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.blokirMember(req.principal, id);
  }

  @SelfService()
  @Delete('me/social/members/:id/block')
  bukaBlokir(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.bukaBlokir(req.principal, id);
  }

  @SelfService()
  @Post('me/social/members/:id/report')
  laporkan(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { alasan?: unknown }) {
    return this.sosial.laporkan(req.principal, id, body ?? {});
  }

  @SelfService()
  @Get('me/social/messages/:id')
  percakapan(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sosial.percakapan(req.principal, id);
  }

  @SelfService()
  @Post('me/social/messages/:id')
  kirimPesan(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { isi?: unknown }) {
    return this.sosial.kirimPesan(req.principal, id, body ?? {});
  }

  /** Laporan member untuk Manager, Owner, dan Super Owner (cakupan cabang). */
  @Get('member-reports')
  daftarLaporan(@Req() req: AuthenticatedRequest, @Query('status') status?: string) {
    return this.sosial.daftarLaporan(req.principal, { status });
  }

  @Post('member-reports/:id/handle')
  tandaiSelesai(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { catatan?: unknown }) {
    return this.sosial.tandaiSelesai(req.principal, id, body ?? {});
  }
}
