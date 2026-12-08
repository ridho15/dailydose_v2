'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  browserPantauChatClient,
  sosialFailure,
  type IsiChatPantau,
  type MemberRingkas,
  type PantauChatClient,
  type PercakapanPantau,
  type PertemananPantau,
  type StatusPertemanan,
} from '@/api-clients/sosial-client';
import { customerClient } from '../../customers/customer-client';
import { Button } from '../../components/actions';
import { Modal } from '../../components/app-feedback';
import { AsyncSearchSelect, type SearchSelectOption } from '../../components/forms';
import { Feedback, Skeleton, StatusBadge } from '../../ui';
import { bahasaAktif, localeIntl, tr, useBahasa } from '../../lib/bahasa';

const waktu = (iso: string) =>
  new Intl.DateTimeFormat(localeIntl(bahasaAktif()), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));

const LABEL_STATUS: Record<StatusPertemanan, { teks: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  BERTEMAN: { teks: 'Berteman', tone: 'success' },
  MENUNGGU: { teks: 'Ajakan menunggu', tone: 'warning' },
  DITOLAK: { teks: 'Ajakan ditolak', tone: 'neutral' },
  DIBATALKAN: { teks: 'Ajakan dibatalkan', tone: 'neutral' },
  TIDAK_BERTEMAN: { teks: 'Tidak berteman lagi', tone: 'neutral' },
};

type Tab = 'AKTIF' | 'PERCAKAPAN' | 'PERTEMANAN';
const TAB: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'AKTIF', label: 'Aktif 24 jam' },
  { id: 'PERCAKAPAN', label: 'Semua percakapan' },
  { id: 'PERTEMANAN', label: 'Pertemanan' },
];

type SearchCustomers = (q: string, cursor?: string) => Promise<{ items: SearchSelectOption[]; nextCursor?: string }>;

const cariMemberBawaan: SearchCustomers = async (q, cursor) => {
  const hasil = await customerClient.list({ q: q.trim() || undefined, cursor });
  return {
    items: hasil.items.map((c) => ({ id: c.id, label: c.displayName, description: c.email ?? c.phoneE164 ?? undefined })),
    nextCursor: hasil.page?.nextCursor ?? undefined,
  };
};

function NamaMember({ m }: { m: MemberRingkas }) {
  return (
    <Link href={`/customers/${m.id}`} className="font-semibold text-dd-forest">
      {m.nama}
    </Link>
  );
}

/**
 * Pantau chat member: semua percakapan dan pertemanan antar member, termasuk isi chat. Hanya Super
 * Owner (izin `member-chat:monitor` dan peran SUPER_OWNER, dicek di server). Membuka chat di sini tidak
 * menandai pesan sebagai dibaca oleh member.
 */
export function PantauChatView({
  client = browserPantauChatClient,
  cariMember = cariMemberBawaan,
}: {
  client?: PantauChatClient;
  cariMember?: SearchCustomers;
}) {
  const { t } = useBahasa();
  const [tab, setTab] = useState<Tab>('AKTIF');
  const [member, setMember] = useState<SearchSelectOption | undefined>();
  const [siap, setSiap] = useState(true);
  const [percakapan, setPercakapan] = useState<PercakapanPantau[] | null>(null);
  const [pertemanan, setPertemanan] = useState<PertemananPantau[] | null>(null);
  const [kursor, setKursor] = useState<string | null>(null);
  const [memuatLagi, setMemuatLagi] = useState(false);
  const [gagal, setGagal] = useState('');
  const [buka, setBuka] = useState<{ a: MemberRingkas; b: MemberRingkas } | null>(null);
  const [isi, setIsi] = useState<IsiChatPantau | null>(null);
  const [gagalIsi, setGagalIsi] = useState('');
  const [memuatIsi, setMemuatIsi] = useState(false);
  const permintaan = useRef(0);

  const muat = useCallback(
    async (cursor?: string) => {
      const nomor = ++permintaan.current;
      const input = { memberId: member?.id, cursor };
      try {
        if (tab !== 'PERTEMANAN') {
          const hasil = await client.percakapan({ ...input, aktif: tab === 'AKTIF' });
          if (nomor !== permintaan.current) return;
          setSiap(hasil.siap);
          setPercakapan((lama) => (cursor && lama ? [...lama, ...hasil.items] : hasil.items));
          setKursor(hasil.nextCursor);
        } else {
          const hasil = await client.pertemanan(input);
          if (nomor !== permintaan.current) return;
          setSiap(hasil.siap);
          setPertemanan((lama) => (cursor && lama ? [...lama, ...hasil.items] : hasil.items));
          setKursor(hasil.nextCursor);
        }
        setGagal('');
      } catch (error) {
        if (nomor !== permintaan.current) return;
        setGagal(tr(sosialFailure(error, 'Data chat member belum dapat dimuat. Muat ulang halaman.')));
      }
    },
    [client, member?.id, tab],
  );

  useEffect(() => {
    setPercakapan(null);
    setPertemanan(null);
    setKursor(null);
    void muat();
  }, [muat]);

  const muatBerikutnya = async () => {
    if (!kursor || memuatLagi) return;
    setMemuatLagi(true);
    await muat(kursor);
    setMemuatLagi(false);
  };

  const bukaChat = async (a: MemberRingkas, b: MemberRingkas, cursor?: string) => {
    setMemuatIsi(true);
    setGagalIsi('');
    if (!cursor) {
      setBuka({ a, b });
      setIsi(null);
    }
    try {
      const hasil = await client.isi(a.id, b.id, cursor);
      setIsi((lama) => (cursor && lama ? { ...hasil, pesan: [...hasil.pesan, ...lama.pesan] } : hasil));
    } catch (error) {
      setGagalIsi(tr(sosialFailure(error, 'Chat belum dapat dimuat. Coba lagi.')));
    } finally {
      setMemuatIsi(false);
    }
  };

  const daftar = tab === 'PERTEMANAN' ? pertemanan : percakapan;
  const nama = (id: string) => (isi ? (id === isi.a.id ? isi.a.nama : isi.b.nama) : '');

  return (
    <section aria-labelledby="pantau-chat-title" className="space-y-5">
      <header>
        <h1 id="pantau-chat-title" className="m-0 text-[26px] font-semibold tracking-[-0.02em] text-dd-ink">
          {t('Pantau chat member')}
        </h1>
        <p className="m-0 mt-1 max-w-[68ch] text-[15px] text-dd-muted">
          {t('Semua percakapan dan pertemanan antar member di fitur Teman. Hanya Super Owner yang bisa membuka halaman ini. Membuka chat di sini tidak menandai pesan sebagai dibaca.')}
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-sm">
          <AsyncSearchSelect
            label={t('Saring per member')}
            value={member?.id ?? ''}
            selectedOption={member}
            placeholder={t('Semua member')}
            loadOptions={cariMember}
            onChange={(_id, option) => setMember(option)}
          />
        </div>
        {member && (
          <Button variant="ghost" onClick={() => setMember(undefined)}>
            {t('Tampilkan semua member')}
          </Button>
        )}
      </div>

      <div role="group" aria-label={t('Jenis data')} className="flex flex-wrap gap-2">
        {TAB.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={tab === s.id}
            onClick={() => setTab(s.id)}
            className={`inline-flex min-h-11 items-center rounded-dd-md border px-4 text-sm font-semibold ${tab === s.id ? 'border-dd-forest bg-dd-forest text-white' : 'border-dd-border-interactive bg-white text-dd-forest'}`}
          >
            {t(s.label)}
          </button>
        ))}
      </div>

      {gagal && (
        <Feedback kind="error" onDismiss={() => setGagal('')}>
          {gagal}
        </Feedback>
      )}

      {!daftar && !gagal ? (
        <Skeleton label={t('Memuat data chat member')} />
      ) : !siap ? (
        <Feedback kind="info">{t('Fitur teman member belum aktif di server (tabel belum dibuat). Hubungi pengembang.')}</Feedback>
      ) : daftar && daftar.length === 0 ? (
        <p className="m-0 rounded-dd-lg border border-dd-line bg-white p-5 text-[15px] text-dd-muted">
          {tab === 'AKTIF'
            ? member
              ? t('{nama} tidak berkirim pesan dalam 24 jam terakhir.', { nama: member.label })
              : t('Tidak ada chat antar member dalam 24 jam terakhir.')
            : tab === 'PERCAKAPAN'
            ? member
              ? t('{nama} belum pernah berkirim pesan dengan member lain.', { nama: member.label })
              : t('Belum ada percakapan antar member.')
            : member
              ? t('{nama} belum pernah mengajak atau diajak berteman.', { nama: member.label })
              : t('Belum ada ajakan berteman antar member.')}
        </p>
      ) : tab !== 'PERTEMANAN' && percakapan ? (
        <ul className="m-0 list-none space-y-3 p-0">
          {percakapan.map((c) => (
            <li key={`${c.a.id}|${c.b.id}`} className="rounded-dd-lg border border-dd-line bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="m-0 min-w-0 text-dd-ink">
                  <NamaMember m={c.a} />
                  <span className="text-dd-muted"> {t('dan')} </span>
                  <NamaMember m={c.b} />
                </p>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge tone={LABEL_STATUS[c.pertemanan].tone}>{t(LABEL_STATUS[c.pertemanan].teks)}</StatusBadge>
                  {c.diblokirOleh.length > 0 && (
                    <StatusBadge tone="danger">{t('Diblokir oleh {nama}', { nama: c.diblokirOleh.join(', ') })}</StatusBadge>
                  )}
                </div>
              </div>
              {c.pesanTerbaru ? (
                <ol className="m-0 mt-3 list-none space-y-2 p-0 text-[15px]">
                  {c.pesanTerbaru.map((p) => (
                    <li
                      key={p.id}
                      className={`max-w-[85%] rounded-dd-md p-3 ${p.dariId === c.a.id ? 'bg-dd-surface-muted' : 'ml-auto bg-dd-forest-soft'}`}
                    >
                      <span className="block text-sm font-semibold text-dd-ink">{p.dariId === c.a.id ? c.a.nama : c.b.nama}</span>
                      <span className="block whitespace-pre-wrap break-words text-dd-ink">{p.isi}</span>
                      <span className="mt-1 block text-xs text-dd-muted">{waktu(p.dikirimPada)}</span>
                    </li>
                  ))}
                </ol>
              ) : c.pesanTerakhir && (
                <p className="m-0 mt-2 line-clamp-2 break-words text-[15px] text-dd-ink">
                  <span className="font-semibold">{c.pesanTerakhir.dariId === c.a.id ? c.a.nama : c.b.nama}:</span>{' '}
                  {c.pesanTerakhir.isi}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-dd-muted">
                  {tab === 'AKTIF' ? t('{n} pesan dalam 24 jam', { n: c.jumlahPesan }) : t('{n} pesan', { n: c.jumlahPesan })}
                  {c.pesanTerakhir ? ` · ${t('terakhir {waktu}', { waktu: waktu(c.pesanTerakhir.dikirimPada) })}` : ''}
                </span>
                <Button variant="secondary" onClick={() => void bukaChat(c.a, c.b)}>
                  {tab === 'AKTIF' ? t('Baca chat lengkap') : t('Baca chat')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : pertemanan ? (
        <ul className="m-0 list-none space-y-3 p-0">
          {pertemanan.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-dd-lg border border-dd-line bg-white p-4">
              <div className="min-w-0">
                <p className="m-0 text-dd-ink">
                  <NamaMember m={p.pengajak} />
                  <span className="text-dd-muted"> {t('mengajak')} </span>
                  <NamaMember m={p.diajak} />
                </p>
                <p className="m-0 mt-1 text-sm text-dd-muted">
                  {t('Diajak {waktu}', { waktu: waktu(p.diajakPada) })}
                  {p.dijawabPada ? ` · ${t('dijawab {waktu}', { waktu: waktu(p.dijawabPada) })}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={LABEL_STATUS[p.status].tone}>{t(LABEL_STATUS[p.status].teks)}</StatusBadge>
                <Button variant="ghost" onClick={() => void bukaChat(p.pengajak, p.diajak)}>
                  {t('Baca chat')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {kursor && daftar && daftar.length > 0 && (
        <div className="flex justify-center">
          <Button variant="secondary" loading={memuatLagi} loadingLabel={t('Memuat…')} onClick={() => void muatBerikutnya()}>
            {t('Muat lebih banyak')}
          </Button>
        </div>
      )}

      <Modal
        open={buka !== null}
        busy={memuatIsi}
        onClose={() => {
          setBuka(null);
          setIsi(null);
          setGagalIsi('');
        }}
        title={buka ? t('Chat {a} dan {b}', { a: buka.a.nama, b: buka.b.nama }) : t('Chat')}
      >
        <div className="flex flex-col gap-3">
          {gagalIsi && (
            <Feedback kind="error" onDismiss={() => setGagalIsi('')}>
              {gagalIsi}
            </Feedback>
          )}
          {isi?.nextCursor && (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                loading={memuatIsi}
                loadingLabel={t('Memuat…')}
                onClick={() => buka && void bukaChat(buka.a, buka.b, isi.nextCursor ?? undefined)}
              >
                {t('Muat pesan sebelumnya')}
              </Button>
            </div>
          )}
          {!isi && memuatIsi ? (
            <Skeleton label={t('Memuat chat')} />
          ) : isi && isi.pesan.length === 0 ? (
            <p className="m-0 text-[15px] text-dd-muted">{t('Keduanya belum pernah berkirim pesan.')}</p>
          ) : isi ? (
            <ol className="m-0 max-h-[60vh] list-none space-y-2 overflow-y-auto p-0 text-[15px]">
              {isi.pesan.map((p) => (
                <li
                  key={p.id}
                  className={`max-w-[85%] rounded-dd-md p-3 ${p.dariId === isi.a.id ? 'bg-dd-surface-muted' : 'ml-auto bg-dd-forest-soft'}`}
                >
                  <span className="block text-sm font-semibold text-dd-ink">{nama(p.dariId)}</span>
                  <span className="block whitespace-pre-wrap break-words text-dd-ink">{p.isi}</span>
                  <span className="mt-1 block text-xs text-dd-muted">
                    {waktu(p.dikirimPada)}
                    {p.dibacaPada ? ` · ${t('dibaca')}` : ` · ${t('belum dibaca')}`}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      </Modal>
    </section>
  );
}
