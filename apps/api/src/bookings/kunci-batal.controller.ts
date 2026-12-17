import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { KunciBatalService } from './kunci-batal.service';

/** Sakelar kunci pembatalan kurang dari 12 jam per cabang. */
@Controller('branches')
@UseGuards(AuthGuard)
export class KunciBatalController {
  constructor(private readonly kunci: KunciBatalService) {}

  @Get(':id/late-cancellation-lock')
  status(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.kunci.status(request.principal, id);
  }

  @Put(':id/late-cancellation-lock')
  ubah(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: { aktif?: unknown }) {
    return this.kunci.ubah(request.principal, id, body ?? {});
  }
}
