import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { Public } from '../identity/route-access';
import { NotifikasiBankService } from './notifikasi-bank.service';

/** HP Notifikasi Bank: hubungkan HP (Owner/Super Owner), terima notifikasi dari HP, daftar dan keputusan staf. */
@Controller()
export class NotifikasiBankController {
  constructor(private readonly bank: NotifikasiBankService) {}

  /** Dipanggil aplikasi Android HP bank tanpa sesi; diamankan token per HP (hash di server, bisa dicabut). */
  @Post('bank-notifications/ingest')
  @Public()
  async terima(@Req() request: Request, @Res() response: Response) {
    const hasil = await this.bank.terima(request.header('authorization'), request.body);
    response.status(hasil.http).json(hasil.body);
  }

  @Post('bank-notifications/devices')
  @UseGuards(AuthGuard)
  @HttpCode(201)
  hubungkan(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    return this.bank.hubungkanHp(request.principal, body ?? {});
  }

  @Get('bank-notifications/devices')
  @UseGuards(AuthGuard)
  daftarHp(@Req() request: AuthenticatedRequest, @Query('branchId') branchId?: string) {
    return this.bank.daftarHp(request.principal, branchId ?? '');
  }

  @Delete('bank-notifications/devices/:id')
  @UseGuards(AuthGuard)
  cabut(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.bank.cabutHp(request.principal, id);
  }

  @Get('bank-notifications')
  @UseGuards(AuthGuard)
  daftar(@Req() request: AuthenticatedRequest, @Query('branchId') branchId?: string, @Query('status') status?: string) {
    return this.bank.daftar(request.principal, { branchId: branchId || undefined, status: status || undefined });
  }

  @Get('bank-notifications/purchase/:purchaseId')
  @UseGuards(AuthGuard)
  untukPesanan(@Req() request: AuthenticatedRequest, @Param('purchaseId') purchaseId: string) {
    return this.bank.untukPesanan(request.principal, purchaseId);
  }

  @Post('bank-notifications/:id/match')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  pasangkan(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.bank.pasangkan(request.principal, id, body ?? {});
  }

  @Post('bank-notifications/:id/ignore')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  abaikan(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.bank.tandaiBukanPenjualan(request.principal, id);
  }

  @Post('bank-notifications/:id/reopen')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  bukaLagi(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.bank.bukaLagi(request.principal, id);
  }
}
