import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { Public, SelfService } from '../identity/route-access';
import { DokuService } from './doku.service';

/** Setelan DOKU per cabang (Super Owner) dan pembayaran QRIS/VA oleh member. */
@Controller()
export class DokuController {
  constructor(private readonly doku: DokuService) {}

  @Get('branches/:id/doku')
  @UseGuards(AuthGuard)
  setelan(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.doku.setelan(request.principal, id);
  }

  @Put('branches/:id/doku')
  @UseGuards(AuthGuard)
  ubah(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.doku.ubahSetelan(request.principal, id, body ?? {});
  }

  /** Hanya pemilik pesanan; pesanan orang lain dijawab 404 di service. */
  @Get('purchases/:id/doku')
  @SelfService()
  @UseGuards(AuthGuard)
  status(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.doku.statusPesanan(request.principal, id);
  }

  @Post('purchases/:id/doku')
  @SelfService()
  @UseGuards(AuthGuard)
  @HttpCode(200)
  bayar(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.doku.buatPembayaran(request.principal, id);
  }

  /** Dipanggil server DOKU (tanpa sesi); diamankan tanda tangan HMAC per cabang atas badan mentah. */
  @Post('payments/doku/notify')
  @Public()
  async notifikasi(@Req() request: Request, @Res() response: Response) {
    const badan = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const header = (nama: string) => {
      const nilai = request.headers[nama];
      return Array.isArray(nilai) ? nilai[0] : nilai;
    };
    const hasil = await this.doku.terimaNotifikasi(
      {
        'client-id': header('client-id'),
        'request-id': header('request-id'),
        'request-timestamp': header('request-timestamp'),
        signature: header('signature'),
      },
      request.originalUrl.split('?')[0] ?? '',
      badan,
    );
    response.status(hasil.http).json({ status: hasil.http === 200 ? 'OK' : 'REJECTED', hasil: hasil.hasil });
  }
}
