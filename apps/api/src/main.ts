import 'reflect-metadata';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

try {
  const envPath = resolve(process.cwd(), '../../.env');
  const directEnvPath = resolve(process.cwd(), '.env');
  if (typeof process.loadEnvFile === 'function') {
    if (existsSync(envPath)) process.loadEnvFile(envPath);
    else if (existsSync(directEnvPath)) process.loadEnvFile(directEnvPath);
  }
} catch {
  // Ignore when env is already provided by container/process
}

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { CorrelationInterceptor } from './platform/correlation.interceptor';
import { SaringRahasiaInterceptor } from './platform/saring-rahasia.interceptor';
import { ProblemDetailsFilter } from './platform/problem-details.filter';
import type { NextFunction, Request, Response } from 'express';
import { json, raw, urlencoded } from 'express';

const HRG_VERIFY_PATH = '/api/v1/integrations/hr-group/verify-credentials';
const HRG_RESET_RATE_LIMIT_PATH = '/api/v1/integrations/hr-group/reset-rate-limit';
const AGENT_APPROVALS_PATH = '/api/v1/agent/approvals/';
const DOKU_NOTIFY_PATH = '/api/v1/payments/doku/notify';
const BANK_NOTIFY_PATH = '/api/v1/bank-notifications/ingest';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  // Percayai 1 hop reverse proxy (Next.js rewrite / Nginx) agar request.ip untuk rate limit menggunakan IP klien.
  const httpAdapter = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, value: unknown) => void;
  };
  httpAdapter?.set?.('trust proxy', 1);
  app.use(
    '/api/v1/uploads/payment-proofs/:id/content',
    raw({ type: 'application/octet-stream', limit: '12mb' }),
  );
  // Credential bridge & rate-limit reset Akun HR Group: tanda tangan HMAC dihitung atas badan mentah.
  app.use(HRG_VERIFY_PATH, raw({ type: () => true, limit: '16kb' }));
  app.use(HRG_RESET_RATE_LIMIT_PATH, raw({ type: () => true, limit: '16kb' }));
  // Notifikasi DOKU: tanda tangan (Digest) dihitung atas badan mentah persis seperti yang dikirim DOKU.
  app.use(DOKU_NOTIFY_PATH, raw({ type: () => true, limit: '64kb' }));
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      process.env.NODE_ENV === 'production' &&
      // Panggilan server-ke-server dari Akun HR Group (tanpa Origin); diamankan HMAC di controllernya.
      request.path !== HRG_VERIFY_PATH &&
      request.path !== HRG_RESET_RATE_LIMIT_PATH &&
      // Notifikasi pembayaran dari server DOKU (tanpa Origin); diamankan tanda tangan HMAC per cabang.
      request.path !== DOKU_NOTIFY_PATH &&
      // Aplikasi Android HP bank (tanpa Origin); diamankan token per HP yang bisa dicabut Owner.
      request.path !== BANK_NOTIFY_PATH &&
      // Agen Lorium (LRMagent) memanggil server-ke-server dengan token Bearer khusus, tanpa cookie.
      !request.path.startsWith(AGENT_APPROVALS_PATH)
    ) {
      const configured = process.env.PUBLIC_WEB_BASE_URL?.trim();
      const expectedOrigin = configured ? new URL(configured).origin : null;
      const origin = request.header('origin');
      if (!expectedOrigin || origin !== expectedOrigin)
        return response.status(403).json({
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'ORIGIN_REJECTED',
        });
    }
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalInterceptors(new CorrelationInterceptor(), new SaringRahasiaInterceptor());
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3001));
}
void bootstrap();
