import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { IdentityModule } from '../identity/identity.module';
import { ClassesModule } from '../classes/classes.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationManagementController } from './notification-management.controller';
import { NotificationManagementService } from './notification-management.service';
import { NotificationWriterService } from './notification-writer.service';
import { WhatsAppGatewayService } from './whatsapp-gateway.service';
import { ReminderScheduleService } from './reminder-schedule.service';
import { NotificationTemplateService } from './notification-template.service';
import { OperationsAutomationController } from './operations-automation.controller';
import { KirimQrController } from './kirim-qr.controller';
import { KirimQrService } from './kirim-qr.service';
import { WaTertautController } from './wa-tertaut.controller';
import { WaTertautService } from './wa-tertaut.service';
import { PesanOtomatisMemberService } from './pesan-otomatis-member.service';
import { InstrukturTerlambatService } from './instruktur-terlambat.service';
import { PemberitahuanSuperOwnerService } from './pemberitahuan-super-owner.service';

@Global()
@Module({
  imports: [DatabaseModule, IdentityModule, ClassesModule],
  controllers: [
    NotificationsController,
    NotificationManagementController,
    OperationsAutomationController,
    KirimQrController,
    WaTertautController,
  ],
  providers: [
    NotificationsService,
    NotificationManagementService,
    NotificationWriterService,
    WhatsAppGatewayService,
    ReminderScheduleService,
    NotificationTemplateService,
    KirimQrService,
    WaTertautService,
    PesanOtomatisMemberService,
    InstrukturTerlambatService,
    PemberitahuanSuperOwnerService,
  ],
  exports: [
    InstrukturTerlambatService,
    PemberitahuanSuperOwnerService,
    WaTertautService,
    PesanOtomatisMemberService,
    KirimQrService,
    NotificationWriterService,
    WhatsAppGatewayService,
    ReminderScheduleService,
    NotificationTemplateService,
  ],
})
export class NotificationsModule {}

