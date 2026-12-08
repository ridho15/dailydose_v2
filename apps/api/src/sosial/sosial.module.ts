import { Module } from '@nestjs/common';
import { FoundationModule } from '../foundation/foundation.module';
import { IdentityModule } from '../identity/identity.module';
import { PantauChatController } from './pantau-chat.controller';
import { PantauChatService } from './pantau-chat.service';
import { SosialMemberController } from './sosial-member.controller';
import { SosialMemberService } from './sosial-member.service';

@Module({
  imports: [IdentityModule, FoundationModule],
  controllers: [SosialMemberController, PantauChatController],
  providers: [SosialMemberService, PantauChatService],
})
export class SosialModule {}
