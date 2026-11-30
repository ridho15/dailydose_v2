import { Controller, Delete, Get, Param, Post, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard';
import { FotoProfilService, MAKS_FOTO_PROFIL_BYTES, type BerkasFoto } from './foto-profil.service';
import { SelfService } from './route-access';

const tanpaCache = (response: Response, mimeType: string) =>
  response.set({
    'Cache-Control': 'private, no-store, max-age=0',
    'Content-Type': mimeType,
    'Content-Disposition': 'inline; filename="foto-profil"',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });

@Controller()
@UseGuards(AuthGuard)
export class FotoProfilController {
  constructor(private readonly foto: FotoProfilService) {}

  /** Multipart: berkas `foto` (JPG, PNG, atau WEBP; minimal 160 x 160 px; maksimal 8 MB). */
  @SelfService()
  @Post('me/profile-photo')
  @UseInterceptors(FileInterceptor('foto', { limits: { fileSize: MAKS_FOTO_PROFIL_BYTES, files: 1 } }))
  simpan(@Req() req: AuthenticatedRequest, @UploadedFile() berkas: BerkasFoto) {
    return this.foto.simpan(req.principal, berkas);
  }

  @SelfService()
  @Delete('me/profile-photo')
  hapus(@Req() req: AuthenticatedRequest) {
    return this.foto.hapus(req.principal);
  }

  @SelfService()
  @Get('me/profile-photo')
  async milikSaya(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    const file = await this.foto.baca(req.principal, req.principal.userId);
    tanpaCache(response, file.mimeType);
    return new StreamableFile(file.stream);
  }

  /** Staf (customer:read / user:read) melihat foto profil member atau staf lain. */
  @Get('users/:id/profile-photo')
  async milikPengguna(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const file = await this.foto.baca(req.principal, id);
    tanpaCache(response, file.mimeType);
    return new StreamableFile(file.stream);
  }
}
