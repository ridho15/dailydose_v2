import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { SelfService } from '../identity/route-access';
import { BahasaAkunService } from './bahasa-akun.service';

@Controller('me/language')
@UseGuards(AuthGuard)
export class BahasaAkunController {
  constructor(private readonly bahasa: BahasaAkunService) {}

  @SelfService()
  @Get()
  baca(@Req() request: AuthenticatedRequest) {
    return this.bahasa.baca(request.principal);
  }

  /** Body `{ bahasa: 'id' | 'en' | 'zh' }`; nilai lain dijawab 422. */
  @SelfService()
  @Put()
  simpan(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.bahasa.simpan(request.principal, body);
  }
}
