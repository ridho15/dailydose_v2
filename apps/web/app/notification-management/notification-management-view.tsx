'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '../components/actions';
import { Textarea, TextInput } from '../components/forms';
import { EmptyState, Feedback, Skeleton, StatusBadge } from '../ui';
import { AdminPageHeader } from '../components/admin/admin-page-header';
import { statusLabel } from '../lib/status-labels';
import { useBahasa, tr } from '../lib/bahasa';

const MAX_BODY = 1000;
const MAX_EMAIL_SUBJECT = 200;
const MAX_EMAIL_INTRO = 800;

class TemplateApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly details: Array<{ issue?: string }> = [],
  ) {
    super(code ?? `HTTP_${status}`);
  }
}

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: { code?: string; details?: Array<{ issue?: string }> };
    };
    throw new TemplateApiError(response.status, body.error?.code, body.error?.details ?? []);
  }
  return response.json();
}

export function templateFailure(error: unknown, fallback: string) {
  const failure = error as TemplateApiError;
  const detail = failure?.details?.[0] as { field?: string; issue?: string } | undefined;
  const issue = detail?.issue ?? '';
  if (failure?.code === 'VALIDATION_ERROR') {
    if (detail?.field === 'subject')
      return issue === 'TOO_LONG'
        ? tr('Subjek email terlalu panjang (maksimal {MAX_EMAIL_SUBJECT} karakter).', { MAX_EMAIL_SUBJECT })
        : tr('Subjek email tidak boleh kosong.');
    if (detail?.field === 'intro')
      return issue === 'TOO_LONG'
        ? tr('Paragraf pembuka terlalu panjang (maksimal {MAX_EMAIL_INTRO} karakter).', { MAX_EMAIL_INTRO })
        : tr('Paragraf pembuka tidak boleh kosong.');
    if (issue.startsWith('UNKNOWN_VARIABLE'))
      return tr('Variabel {{{variabel}}} tidak dikenal untuk template ini. Pakai hanya variabel yang tercantum.', { variabel: issue.split(':')[1] ?? '' });
    if (issue === 'MALFORMED_PLACEHOLDER')
      return tr('Ada kurung ganda {{ }} yang tidak lengkap. Tulis variabel seperti {{nama}}.');
    if (issue === 'TOO_LONG') return tr('Isi pesan terlalu panjang (maksimal {MAX_BODY} karakter).', { MAX_BODY });
    if (issue === 'REQUIRED') return tr('Isi pesan tidak boleh kosong.');
    return tr('Isi template belum valid.');
  }
  if (failure?.status === 403) return tr('Anda tidak memiliki izin mengelola template notifikasi.');
  return fallback;
}

type CatalogItem = {
  templateKey: string;
  label: string;
  description: string;
  channel?: string;
  variables?: string[];
  defaultBody?: string;
  subject?: string;
  intro?: string;
};
type TemplateItem = {
  id: string;
  templateKey: string;
  version: number;
  body: string;
  subject?: string | null;
  updatedAt: string;
};

function TemplateCard({
  entry,
  live,
  busy,
  run,
}: {
  entry: CatalogItem;
  live?: TemplateItem;
  busy: boolean;
  run(action: () => Promise<unknown>, success: string): Promise<boolean>;
}) {
  const { t } = useBahasa();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');

  const startEditing = () => {
    setBody(live?.body ?? entry.defaultBody ?? '');
    setPreview('');
    setPreviewError('');
    setOpen(true);
  };

  const save = () =>
    api(`/notification-management/templates/${entry.templateKey}`, {
      method: 'PUT',
      body: JSON.stringify({ body }),
    });

  const reset = () =>
    run(
      () =>
        api(`/notification-management/templates/${entry.templateKey}/reset`, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
      t('Template kembali memakai teks bawaan.'),
    );

  const showPreview = async () => {
    setPreviewError('');
    try {
      const result = await api('/notification-management/templates/preview', {
        method: 'POST',
        body: JSON.stringify({ templateKey: entry.templateKey, body }),
      });
      setPreview(result.text);
    } catch (error) {
      setPreview('');
      setPreviewError(templateFailure(error, t('Pratinjau belum dapat dibuat.')));
    }
  };

  return (
    <li className="rounded-dd-lg border border-dd-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-dd-ink">{entry.label}</h3>
          <p className="mt-0.5 text-sm text-dd-muted">{entry.description}</p>
        </div>
        <StatusBadge tone={live ? 'success' : 'neutral'}>
          {live ? t('Memakai teks tersimpan') : t('Memakai teks bawaan')}
        </StatusBadge>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!open && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={startEditing}>
            {t('Ubah teks pesan')}
          </Button>
        )}
        {live && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reset()}>
            {t('Kembali ke teks bawaan')}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4 grid gap-3 rounded-dd-md border border-dd-line bg-dd-surface-muted p-4">
          <Textarea
            label={t('Isi pesan')}
            value={body}
            rows={9}
            maxLength={MAX_BODY}
            onChange={(event) => setBody(event.target.value)}
            description={t('{length}/{MAX_BODY} karakter. Gunakan *tebal* dan _miring_ gaya WhatsApp.', { length: body.length, MAX_BODY })}
          />
          <p className="text-xs text-dd-muted">
            {t('Variabel yang tersedia:')}
            {(entry.variables ?? []).map((name) => (
              <code key={name} className="mr-1.5 rounded bg-white px-1.5 py-0.5 font-mono">
                {`{{${name}}}`}
              </code>
            ))}
          </p>
          {previewError && <Feedback kind="error">{previewError}</Feedback>}
          {preview && (
            <div>
              <p className="mb-1 text-xs font-semibold text-dd-muted">{t('Pratinjau (data contoh)')}</p>
              <pre className="whitespace-pre-wrap rounded-dd-md border border-dd-line bg-white p-3 text-sm">
                {preview}
              </pre>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void showPreview()}>
              {t('Pratinjau')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setBody(entry.defaultBody ?? '');
                setPreview('');
              }}
            >
              {t('Muat teks bawaan')}
            </Button>
            <Button
              size="sm"
              disabled={busy || body.trim().length === 0}
              onClick={() =>
                void run(save, t('Template tersimpan dan dipakai pada pengiriman berikutnya.')).then(
                  (ok) => ok && setOpen(false),
                )
              }
            >
              {t('Simpan & pakai')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              {t('Tutup')}
            </Button>
          </div>
        </div>
      )}

    </li>
  );
}

function EmailTemplateCard({
  entry,
  live,
  busy,
  run,
}: {
  entry: CatalogItem;
  live?: TemplateItem;
  busy: boolean;
  run(action: () => Promise<unknown>, success: string): Promise<boolean>;
}) {
  const { t } = useBahasa();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [intro, setIntro] = useState('');
  const [preview, setPreview] = useState<{ subject: string; text: string } | null>(null);
  const [previewError, setPreviewError] = useState('');

  const startEditing = () => {
    setSubject(live?.subject ?? entry.subject ?? '');
    setIntro(live?.body ?? entry.intro ?? '');
    setPreview(null);
    setPreviewError('');
    setOpen(true);
  };

  const save = () =>
    api(`/notification-management/templates/${entry.templateKey}`, {
      method: 'PUT',
      body: JSON.stringify({ body: { subject, intro } }),
    });

  const reset = () =>
    run(
      () =>
        api(`/notification-management/templates/${entry.templateKey}/reset`, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
      t('Template kembali memakai teks bawaan.'),
    );

  const showPreview = async () => {
    setPreviewError('');
    try {
      const result = await api('/notification-management/templates/preview', {
        method: 'POST',
        body: JSON.stringify({ templateKey: entry.templateKey, body: { subject, intro } }),
      });
      setPreview({ subject: result.subject, text: result.text });
    } catch (error) {
      setPreview(null);
      setPreviewError(templateFailure(error, t('Pratinjau belum dapat dibuat.')));
    }
  };

  const complete = subject.trim().length > 0 && intro.trim().length > 0;

  return (
    <li className="rounded-dd-lg border border-dd-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-dd-ink">{entry.label}</h3>
          <p className="mt-0.5 text-sm text-dd-muted">{entry.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge tone="neutral">{t('Email')}</StatusBadge>
          <StatusBadge tone={live ? 'success' : 'neutral'}>
            {live ? t('Memakai teks tersimpan') : t('Memakai teks bawaan')}
          </StatusBadge>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!open && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={startEditing}>
            {t('Ubah subjek & isi')}
          </Button>
        )}
        {live && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reset()}>
            {t('Kembali ke teks bawaan')}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4 grid gap-3 rounded-dd-md border border-dd-line bg-dd-surface-muted p-4">
          <TextInput
            label={t('Subjek email')}
            value={subject}
            maxLength={MAX_EMAIL_SUBJECT}
            onChange={(event) => setSubject(event.target.value)}
            description={t('{length}/{MAX_EMAIL_SUBJECT} karakter.', { length: subject.length, MAX_EMAIL_SUBJECT })}
          />
          <Textarea
            label={t('Paragraf pembuka')}
            value={intro}
            rows={4}
            maxLength={MAX_EMAIL_INTRO}
            onChange={(event) => setIntro(event.target.value)}
            description={t('{length}/{MAX_EMAIL_INTRO} karakter. Tombol aksi dan tautannya tetap dari sistem dan tidak bisa diubah di sini.', { length: intro.length, MAX_EMAIL_INTRO })}
          />
          {previewError && <Feedback kind="error">{previewError}</Feedback>}
          {preview && (
            <div>
              <p className="mb-1 text-xs font-semibold text-dd-muted">{t('Pratinjau (data contoh)')}</p>
              <div className="rounded-dd-md border border-dd-line bg-white p-3 text-sm">
                <p className="m-0 font-semibold text-dd-ink">{preview.subject}</p>
                <p className="mt-2 whitespace-pre-wrap text-dd-ink">{preview.text}</p>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void showPreview()}>
              {t('Pratinjau')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setSubject(entry.subject ?? '');
                setIntro(entry.intro ?? '');
                setPreview(null);
              }}
            >
              {t('Muat teks bawaan')}
            </Button>
            <Button
              size="sm"
              disabled={busy || !complete}
              onClick={() =>
                void run(save, t('Template tersimpan dan dipakai pada pengiriman berikutnya.')).then(
                  (ok) => ok && setOpen(false),
                )
              }
            >
              {t('Simpan & pakai')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              {t('Tutup')}
            </Button>
          </div>
        </div>
      )}

    </li>
  );
}

export function NotificationManagementView() {
  const { t } = useBahasa();
  const [data, setData] = useState<any>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api('/notification-management')
        .then(setData)
        .catch(() => setError(tr('Manajemen Notifikasi belum dapat dimuat.'))),
    [],
  );
  useEffect(() => void load(), [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(success);
      await load();
      return true;
    } catch (cause) {
      setError(templateFailure(cause, t('Perubahan template belum dapat disimpan.')));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return error ? (
      <Feedback kind="error">{error}</Feedback>
    ) : (
      <Skeleton label={t('Memuat Manajemen Notifikasi')} />
    );

  const catalog: CatalogItem[] = data.catalog ?? [];
  const templates: TemplateItem[] = data.templates ?? [];

  return (
    <section className="space-y-6">
      <AdminPageHeader
        title={t('Manajemen Notifikasi')}
        description={t('Atur teks pesan pengingat WhatsApp yang dikirim ke pelanggan. Teks yang disimpan langsung dipakai pada pengiriman berikutnya; tanpa teks tersimpan, sistem memakai teks bawaan.')}
      />
      {error && <Feedback kind="error">{error}</Feedback>}
      {message && <Feedback kind="status">{message}</Feedback>}
      <Feedback kind="info">
        {t('Jadwal dan pemantauan pengingat (H-7, H-3, H-1, dan ajakan perpanjang) ada di')}
        <Link className="font-semibold underline" href="/workspace/reminders">
          {t('Otomasi WA')}
        </Link>
        {t('. Untuk email, hanya subjek dan paragraf pembuka yang dapat diedit; tombol aksi dan tautannya selalu dari sistem. Status pengiriman email ada di')}
        <Link className="font-semibold underline" href="/operations">
          {t('Operasional')}
        </Link>
        .
      </Feedback>
      {catalog.length === 0 && (
        <EmptyState
          title={t('Belum ada template')}
          description={t('Belum ada jenis pesan yang dapat diatur.')}
        />
      )}
      <ul className="grid list-none gap-4 p-0 lg:grid-cols-2">
        {catalog.map((entry) => {
          const live = templates.find((item) => item.templateKey === entry.templateKey);
          return entry.channel === 'EMAIL' ? (
            <EmailTemplateCard key={entry.templateKey} entry={entry} live={live} busy={busy} run={run} />
          ) : (
            <TemplateCard key={entry.templateKey} entry={entry} live={live} busy={busy} run={run} />
          );
        })}
      </ul>
      <div className="rounded-dd-lg border border-dd-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t('Pengiriman terbaru')}</h2>
          <span className="text-xs text-dd-muted">
            {t('Terkirim {terkirim} · Gagal {gagal}', { terkirim: data.metrics?.DELIVERED ?? 0, gagal: data.metrics?.FAILED ?? 0 })}
          </span>
        </div>
        {!data.deliveries.length && (
          <div className="mt-3">
            <EmptyState
              title={t('Belum ada pengiriman')}
              description={t('Pengiriman pengingat akan tercatat di sini setelah Otomasi WA berjalan.')}
            />
          </div>
        )}
        <ul className="mt-3 divide-y divide-dd-line">
          {data.deliveries.map((item: any) => (
            <li key={item.id} className="py-3 text-sm">
              <strong>{item.eventType}</strong>
              <div className="text-dd-muted">
                {item.recipientMasked} · {statusLabel(item.status)}
                {item.attemptCount > 1 ? t(' · percobaan {attemptCount}', { attemptCount: item.attemptCount }) : ''}
              </div>
            </li>
          ))}
        </ul>
        <Link
          href="/operations"
          className="mt-4 inline-block font-semibold text-dd-forest hover:underline"
        >
          {t('Buka percobaan ulang dan antrean gagal di Operations')}
        </Link>
      </div>
    </section>
  );
}
