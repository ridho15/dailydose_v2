import { PenyesuaianBuktiController } from './penyesuaian-bukti.controller';
import { KoreksiJamService } from './koreksi-jam.service';
import { PayrollInstrukturService } from './payroll-instruktur.service';
import { RingkasanKeuanganController } from './ringkasan-keuangan.controller';
import { RingkasanKeuanganService } from './ringkasan-keuangan.service';
import { PenyesuaianBuktiService } from './penyesuaian-bukti.service';
import { Module } from '@nestjs/common';
import { DokuController } from './doku.controller';
import { DokuService } from './doku.service';
import { NotifikasiBankController } from './notifikasi-bank.controller';
import { NotifikasiBankService } from './notifikasi-bank.service';
import { DatabaseModule } from '../database/database.module';
import { FoundationModule } from '../foundation/foundation.module';
import { IdentityModule } from '../identity/identity.module';
import { PackagesController } from './packages.controller';
import { CustomerOrderService } from './pembelian-paket.service';
import {
  ConfigGatedMalwareScanProvider,
  ConfigGatedObjectStorageProvider,
} from './proof-providers';
import { PackageAccessService } from './package-access.service';
import { PackageCatalogService } from './katalog-paket.service';
import { AutoBuktiService } from './auto-bukti.service';
import { MaksTemanMassalService } from './maks-teman-massal.service';
import { PaymentAccountService } from './rekening-pembayaran.service';
import { PaymentReviewService } from './verifikasi-pembayaran.service';
import { PaymentProofService } from './bukti-pembayaran.service';
import { VoucherService } from './voucher.service';
import { PackagePricingService } from './kalkulasi-harga-paket.service';
import { PackagePromotionService } from './package-promotion.service';

import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
import { FinanceController } from './finance.controller';
import { AntreanTertinggalController, RetentionController } from './retention.controller';
import { AntreanTertinggalService } from './antrean-tertinggal.service';
import { KotakTindakanService } from './kotak-tindakan.service';
import { TargetController } from './target.controller';
import { TargetService } from './target.service';
import { RetentionService } from './retention.service';
import { FinanceService } from './finance.service';
import { SettlementOwnerService } from './settlement-owner.service';
import { TransferHonorService } from './transfer-honor.service';
import { PembayaranHonorService } from './pembayaran-honor.service';
import { ModalSesiService } from './modal-sesi.service';

import { PaymentExpirationWorkerService } from './payment-expiration-worker';
import { KoreksiPembelianService } from './koreksi-pembelian.service';
import { RefundPaketService } from './refund-paket.service';
import { RefundPaketController } from './refund-paket.controller';
import { PembelianBaruController } from './pembelian-baru.controller';
import { PembelianBaruService } from './pembelian-baru.service';
import { StokMinumanController } from './stok-minuman.controller';
import { StokMinumanService } from './stok-minuman.service';

@Module({
  imports: [DatabaseModule, FoundationModule, IdentityModule],
  controllers: [
    DokuController,
    NotifikasiBankController,
    StokMinumanController,
    PembelianBaruController,
    RefundPaketController,
    PackagesController,
    LedgerController,
    PenyesuaianBuktiController,
    RingkasanKeuanganController,
    FinanceController,
    RetentionController,
    AntreanTertinggalController,
    TargetController,
  ],
  providers: [
    DokuService,
    NotifikasiBankService,
    StokMinumanService,
    PembelianBaruService,
    RefundPaketService,
    KoreksiPembelianService,
    SettlementOwnerService,
    TransferHonorService,
    PembayaranHonorService,
    ModalSesiService,
    PenyesuaianBuktiService,
    KoreksiJamService,
    PayrollInstrukturService,
    RingkasanKeuanganService,
    CustomerOrderService,
    PackageAccessService,
    PackageCatalogService,
    MaksTemanMassalService,
    PaymentAccountService,
    PaymentReviewService,
    AutoBuktiService,
    PaymentProofService,
    ConfigGatedObjectStorageProvider,
    ConfigGatedMalwareScanProvider,
    VoucherService,
    PackagePricingService,
    PackagePromotionService,
    LedgerService,
    FinanceService,
    RetentionService,
    AntreanTertinggalService,
    KotakTindakanService,
    TargetService,
    PaymentExpirationWorkerService,
  ],
  exports: [LedgerService, FinanceService, PaymentExpirationWorkerService, KotakTindakanService],
})
export class PackagesModule {}
