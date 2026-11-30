import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { BahasaAkunController } from './bahasa-akun.controller';
import { BahasaAkunService } from './bahasa-akun.service';

@Module({
  imports: [IdentityModule],
  controllers: [BahasaAkunController],
  providers: [BahasaAkunService],
})
export class BahasaModule {}
