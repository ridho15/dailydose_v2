import { Module } from '@nestjs/common';
import { FoundationModule } from '../foundation/foundation.module';
import { IdentityModule } from '../identity/identity.module';
import { SosialMemberController } from './sosial-member.controller';
import { SosialMemberService } from './sosial-member.service';

@Module({
  imports: [IdentityModule, FoundationModule],
  controllers: [SosialMemberController],
  providers: [SosialMemberService],
})
export class SosialModule {}
