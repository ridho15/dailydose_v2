import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { IdentityModule } from '../identity/identity.module';
import { PackagesModule } from '../packages/packages.module';
import { AgentApprovalsController } from './agent-approvals.controller';
import { AgentApprovalsService } from './agent-approvals.service';

@Module({
  imports: [IdentityModule, BookingsModule, PackagesModule],
  controllers: [AgentApprovalsController],
  providers: [AgentApprovalsService],
})
export class AgentApprovalsModule {}
