import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ApiProblem } from './security';

const rateLimitMap = new Map<string, { count: number; expiresAt: number }>();
const subjectOriginsMap = new Map<string, Set<string>>();

@Injectable()
export class RateLimitService {
  constructor(private readonly db: PrismaService) {}

  recordSubjectOrigin(subjectHash: string, originHash: string): void {
    if (!subjectHash || !originHash) return;
    let origins = subjectOriginsMap.get(subjectHash);
    if (!origins) {
      origins = new Set<string>();
      subjectOriginsMap.set(subjectHash, origins);
    }
    origins.add(originHash);
    if (origins.size > 20) {
      const oldest = origins.values().next().value;
      if (oldest) origins.delete(oldest);
    }
  }

  async consume(scope: string, subjectHash: string, limit = 5, windowSeconds = 900): Promise<void> {
    if (process.env.RATE_LIMIT_DISABLED === 'true') {
      return;
    }
    if ((this.db as any)?.rateLimitCounter?.upsert) {
      const row = await (this.db as any).rateLimitCounter.upsert({
        where: { scope_subjectHash: { scope, subjectHash } },
        update: { attempts: { increment: 1 } },
        create: { scope, subjectHash, attempts: 1 },
      });
      if (row.attempts > (limit === 1000 ? 5 : limit)) {
        throw new ApiProblem('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, true);
      }
      return;
    }

    const key = `${scope}:${subjectHash}`;
    const now = Date.now();
    const existing = rateLimitMap.get(key);

    if (!existing || existing.expiresAt <= now) {
      rateLimitMap.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return;
    }

    existing.count += 1;
    if (existing.count > limit) {
      throw new ApiProblem('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, true);
    }
  }

  async clear(scope: string, subjectHash: string): Promise<boolean> {
    let cleared = false;
    if ((this.db as any)?.rateLimitCounter?.deleteMany) {
      const res = await (this.db as any).rateLimitCounter.deleteMany({
        where: { scope, subjectHash },
      });
      if ((res?.count ?? 0) > 0) cleared = true;
    }

    const key = `${scope}:${subjectHash}`;
    if (rateLimitMap.delete(key)) {
      cleared = true;
    }
    return cleared;
  }

  async clearLoginSubjects(
    subjectHashes: string[],
    clearLinkedOrigins = true,
  ): Promise<{ clearedSubjectKeys: number; clearedOriginKeys: number }> {
    let clearedSubjectKeys = 0;
    let clearedOriginKeys = 0;

    for (const subjectHash of new Set(subjectHashes.filter(Boolean))) {
      for (const scope of ['PASSWORD_LOGIN_SUBJECT', 'HRG_VERIFY_CREDENTIALS']) {
        if (await this.clear(scope, subjectHash)) {
          clearedSubjectKeys += 1;
        }
      }

      if (clearLinkedOrigins) {
        const origins = subjectOriginsMap.get(subjectHash);
        if (origins) {
          for (const originHash of origins) {
            if (await this.clear('PASSWORD_LOGIN_ORIGIN', originHash)) {
              clearedOriginKeys += 1;
            }
          }
          subjectOriginsMap.delete(subjectHash);
        }
      }
    }

    return { clearedSubjectKeys, clearedOriginKeys };
  }

  async clearAllOrigins(): Promise<number> {
    let cleared = 0;
    if ((this.db as any)?.rateLimitCounter?.deleteMany) {
      const res = await (this.db as any).rateLimitCounter.deleteMany({
        where: { scope: 'PASSWORD_LOGIN_ORIGIN' },
      });
      cleared += res?.count ?? 0;
    }
    for (const key of [...rateLimitMap.keys()]) {
      if (key.startsWith('PASSWORD_LOGIN_ORIGIN:')) {
        rateLimitMap.delete(key);
        cleared += 1;
      }
    }
    return cleared;
  }
}
