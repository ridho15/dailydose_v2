import { defaultEmailCopy, renderEmail, type EmailTemplateKey } from '@dailydose/notification-core';
import { adalahTeks, terjemahkanServer, type Bahasa, type TeksServer, type VariabelServer } from './bahasa';

/**
 * Teks tombol aksi bawaan untuk email yang benar-benar dikirim sistem (lihat EMAIL_TEMPLATE_REGISTRY);
 * sama dengan `templateCopy` di @dailydose/notification-core. Template lain tetap dikirim berbahasa Indonesia.
 */
const AKSI_EMAIL: Partial<Record<EmailTemplateKey, string>> = {
  AUTH_ACCOUNT_ACTIVATION_V1: 'Aktifkan akun',
  AUTH_PASSWORD_SETUP_V1: 'Atur password',
  AUTH_PASSWORD_RESET_V1: 'Reset password',
  ORDER_ACTION_REQUIRED_V1: 'Periksa pesanan',
  ORDER_APPROVED_V1: 'Lihat paket',
  ORDER_REJECTED_V1: 'Lihat pesanan',
};
const KAKI_EMAIL = 'Pesan otomatis dari Daily Dose Pilates. Jangan membalas email ini.';

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

/** Nilai variabel yang aman disimpan sebagai JSON di amplop email (penyusun fungsi dirender ke Indonesia). */
function untukJson(vars: VariabelServer | undefined): Record<string, unknown> | undefined {
  if (!vars) return undefined;
  const hasil: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(vars))
    hasil[k] = typeof v === 'function' ? v('id') : adalahTeks(v) ? { t: v.t, v: untukJson(v.v) } : v;
  return hasil;
}

/**
 * Variabel `detail` email dari templat: `detail` berisi teks Indonesia (dipakai renderer lama dan
 * penerima berbahasa Indonesia), `detail_t`/`detail_v` menyimpan templat + variabelnya supaya saat
 * dikirim bisa dirender ke bahasa akun penerima.
 */
export function variabelDetailEmail(detail: TeksServer): { detail: string; detail_t: string; detail_v?: string } {
  const v = untukJson(detail.v);
  return {
    detail: terjemahkanServer('id', detail.t, detail.v),
    detail_t: detail.t,
    ...(v ? { detail_v: JSON.stringify(v) } : {}),
  };
}

function detailUntuk(bahasa: Bahasa, variables: Record<string, string>): string | undefined {
  if (variables.detail_t) {
    let vars: VariabelServer | undefined;
    try {
      vars = variables.detail_v ? (JSON.parse(variables.detail_v) as VariabelServer) : undefined;
    } catch {
      return variables.detail?.trim() || undefined;
    }
    return terjemahkanServer(bahasa, variables.detail_t, vars).trim() || undefined;
  }
  const detail = variables.detail?.trim();
  return detail ? terjemahkanServer(bahasa, detail) : undefined;
}

/**
 * Merender email ke bahasa akun penerima. Bahasa Indonesia memakai `renderEmail` apa adanya (termasuk
 * subjek/paragraf pembuka yang diterbitkan staf). Bahasa lain memakai terjemahan teks bawaan, karena
 * teks terbitan staf ditulis dalam bahasa Indonesia; tata letak dan tautan sama persis.
 */
export function renderEmailBahasa(
  bahasa: Bahasa,
  templateKey: EmailTemplateKey,
  variables: Record<string, string>,
  override?: { subject?: string; intro?: string },
) {
  const aksi = AKSI_EMAIL[templateKey];
  if (bahasa === 'id' || !aksi) return renderEmail(templateKey, variables, override);
  const base = defaultEmailCopy(templateKey);
  const href = variables.href?.trim();
  if (href && !href.startsWith('https://')) throw new Error('EMAIL_TEMPLATE_INVALID_HREF');
  const subject = terjemahkanServer(bahasa, base.subject);
  const intro = terjemahkanServer(bahasa, base.intro);
  const tombol = terjemahkanServer(bahasa, aksi);
  const detail = detailUntuk(bahasa, variables);
  const text = [intro, detail, href ? `${tombol}: ${href}` : undefined].filter(Boolean).join('\n\n');
  const html = [
    '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">',
    `<p>${escapeHtml(intro)}</p>`,
    detail ? `<p>${escapeHtml(detail)}</p>` : '',
    href
      ? `<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 16px;background:#1f2937;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(tombol)}</a></p>`
      : '',
    `<p style="font-size:12px;color:#6b7280">${escapeHtml(terjemahkanServer(bahasa, KAKI_EMAIL))}</p>`,
    '</div>',
  ].join('');
  return { subject, html, text };
}
