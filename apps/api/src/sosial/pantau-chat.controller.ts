import { Controller, Get, Header, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { PantauChatService } from './pantau-chat.service';

/** Pantau chat member: hanya Super Owner (izin `member-chat:monitor` dan peran SUPER_OWNER, dicek di service). */
@Controller('member-chats')
@UseGuards(AuthGuard)
export class PantauChatController {
  constructor(private readonly pantau: PantauChatService) {}

  @Get('conversations')
  @Header('Cache-Control', 'private, no-store')
  daftarPercakapan(
    @Req() req: AuthenticatedRequest,
    @Query('memberId') memberId?: string,
    @Query('cursor') cursor?: string,
    @Query('aktif') aktif?: string,
  ) {
    return this.pantau.daftarPercakapan(req.principal, { memberId, cursor, aktif });
  }

  @Get('friendships')
  @Header('Cache-Control', 'private, no-store')
  daftarPertemanan(@Req() req: AuthenticatedRequest, @Query('memberId') memberId?: string, @Query('cursor') cursor?: string) {
    return this.pantau.daftarPertemanan(req.principal, { memberId, cursor });
  }

  @Get('conversations/:a/:b')
  @Header('Cache-Control', 'private, no-store')
  isiPercakapan(@Req() req: AuthenticatedRequest, @Param('a') a: string, @Param('b') b: string, @Query('cursor') cursor?: string) {
    return this.pantau.isiPercakapan(req.principal, a, b, { cursor });
  }
}
