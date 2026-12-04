import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../foundation/audit.service';
import type { SessionPrincipal } from './identity.service';
import { validateIdentityDocumentUpload } from './identity-document-upload';
import { PolicyService } from './policy.service';
import { PRIVATE_FILE_STORAGE, type PrivateFileStorage } from './private-file-storage';
import { ApiProblem } from './security';

/**
 * Foto profil (foto muka) milik setiap akun, disimpan di penyimpanan privat; kuncinya di kolom
 * `profil_pengguna.avatarUrl` yang sudah ada (tidak ada perubahan tabel). Berbeda dari selfie
 * verifikasi: foto profil tidak mengubah status verifikasi.
 *
 * Yang boleh melihat: pemiliknya, dan staf yang memegang `customer:read` atau `user:read` (mis. meja
 * depan mengenali member). Member lain TIDAK pernah melihat foto ini (aturan fitur Teman).
 */
export const MAKS_FOTO_PROFIL_BYTES = 8_000_000;
const EKSTENSI: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const ID = /^[0-9a-f-]{36}$/i;

export type BerkasFoto = { buffer?: Buffer; mimetype?: string; originalname?: string; size?: number } | undefined;

/** Penanda versi foto untuk cache browser (bukan rahasia; tidak membuka kunci berkas). */
export const versiFoto = (kunci: string | null | undefined) =>
  kunci ? createHash('sha256').update(kunci).digest('hex').slice(0, 16) : null;

@Injectable()
export class FotoProfilService {
  constructor(
    private readonly db: PrismaService,
    private readonly policy: PolicyService,
    @Optional() @Inject(PRIVATE_FILE_STORAGE) private readonly storage?: PrivateFileStorage,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private penyimpanan(): PrivateFileStorage {
    if (!this.storage) throw new ApiProblem('STORAGE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE, true);
    return this.storage;
  }

  private async kunci(userId: string): Promise<string | null> {
    const row = await this.db.profilPengguna.findUnique({ where: { userId }, select: { avatarUrl: true } });
    return row?.avatarUrl?.startsWith('profile-photos/') ? row.avatarUrl : null;
  }

  async simpan(principal: SessionPrincipal, berkas: BerkasFoto) {
    if (!berkas?.buffer?.length) throw new ApiProblem('PHOTO_REQUIRED', HttpStatus.UNPROCESSABLE_ENTITY, false, [{ field: 'foto', issue: 'REQUIRED' }]);
    let foto;
    try {
      foto = validateIdentityDocumentUpload(
        { originalName: berkas.originalname || 'foto', claimedMimeType: berkas.mimetype ?? '', buffer: berkas.buffer },
        MAKS_FOTO_PROFIL_BYTES,
      );
    } catch {
      throw new ApiProblem('PHOTO_REJECTED', HttpStatus.UNPROCESSABLE_ENTITY, false, [
        { field: 'foto', issue: berkas.buffer.length > MAKS_FOTO_PROFIL_BYTES ? 'TOO_LARGE' : 'INVALID_IMAGE' },
      ]);
    }
    const storage = this.penyimpanan();
    const lama = await this.kunci(principal.userId);
    const baru = `profile-photos/${principal.userId}/${randomUUID()}.${EKSTENSI[foto.mimeType]}`;
    await storage.put({ key: baru, content: foto.buffer });
    try {
      await this.db.profilPengguna.upsert({
        where: { userId: principal.userId },
        create: { userId: principal.userId, avatarUrl: baru },
        update: { avatarUrl: baru },
      });
    } catch (error) {
      await storage.delete(baru).catch(() => undefined);
      throw error;
    }
    if (lama) await storage.delete(lama).catch(() => undefined);
    await this.audit?.catat(null, {
      actorId: principal.userId,
      action: 'profile.photo_updated',
      objectType: 'User',
      objectId: principal.userId,
      afterMasked: { lebar: foto.width, tinggi: foto.height, ukuranByte: foto.sizeBytes },
    });
    return { fotoProfil: versiFoto(baru) };
  }

  async hapus(principal: SessionPrincipal) {
    const lama = await this.kunci(principal.userId);
    if (!lama) return { fotoProfil: null };
    await this.db.profilPengguna.update({ where: { userId: principal.userId }, data: { avatarUrl: null } });
    await this.storage?.delete(lama).catch(() => undefined);
    await this.audit?.catat(null, { actorId: principal.userId, action: 'profile.photo_removed', objectType: 'User', objectId: principal.userId });
    return { fotoProfil: null };
  }

  /** Foto milik `userId`: pemiliknya sendiri, atau staf dengan izin baca data member/pengguna. */
  async baca(principal: SessionPrincipal, userId: string): Promise<{ mimeType: string; stream: Readable }> {
    const tidakAda = () => new ApiProblem('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND);
    if (!ID.test(userId)) throw tidakAda();
    if (userId !== principal.userId) this.policy.requireAnyCapability(principal.capabilities, ['customer:read', 'user:read']);
    const kunci = await this.kunci(userId);
    if (!kunci || !this.storage) throw tidakAda();
    const ext = kunci.split('.').pop() ?? '';
    const mimeType = Object.entries(EKSTENSI).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
    return { mimeType, stream: await this.storage.read(kunci) };
  }
}
