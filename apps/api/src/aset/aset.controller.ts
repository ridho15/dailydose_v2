import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { AsetService } from './aset.service';

/** Aset equipment per cabang. Izin per peran dicek di service (`asset:*`, dibatasi cabang). */
@Controller('assets')
@UseGuards(AuthGuard)
export class AsetController {
  constructor(private readonly aset: AsetService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  daftar(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
    @Query('q') q?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.aset.daftar(req.principal, { branchId, q, cursor });
  }

  @Get('labels')
  @Header('Cache-Control', 'private, no-store')
  label(@Req() req: AuthenticatedRequest, @Query('ids') ids?: string) {
    return this.aset.untukLabel(req.principal, ids);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.aset.detail(req.principal, id);
  }

  @Post()
  tambah(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    return this.aset.tambah(req.principal, body ?? {});
  }

  @Patch(':id')
  ubah(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.aset.ubah(req.principal, id, body ?? {});
  }

  @Delete(':id')
  hapus(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.aset.hapus(req.principal, id);
  }
}
