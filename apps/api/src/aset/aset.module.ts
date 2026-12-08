import { Module } from '@nestjs/common';
import { FoundationModule } from '../foundation/foundation.module';
import { IdentityModule } from '../identity/identity.module';
import { AsetController } from './aset.controller';
import { AsetService } from './aset.service';

@Module({
  imports: [IdentityModule, FoundationModule],
  controllers: [AsetController],
  providers: [AsetService],
})
export class AsetModule {}
