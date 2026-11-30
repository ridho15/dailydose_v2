#!/usr/bin/env bash
# Latihan DR (aturan 14: DR Exercise): pulihkan satu backup ke MySQL sementara, ukur waktunya, dan hitung
# isi tabel penting. Tidak menyentuh database produksi; container sementara dihapus di akhir.
#
#   scripts/ops/uji-restore.sh                       # backup harian terbaru dari bucket offsite
#   scripts/ops/uji-restore.sh daily/<berkas>        # backup tertentu dari bucket
#   scripts/ops/uji-restore.sh /path/<berkas>.enc    # berkas lokal
#
# Membaca BACKUP_ENV_FILE yang sama dengan backup-offsite.sh. Catat hasilnya di docs/sdlc/03-DR-RUNBOOK.md.
set -euo pipefail
umask 077

SUMBER="${1:-}"
ENV_FILE="${BACKUP_ENV_FILE:-/etc/dailydose/backup.env}"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; source "$ENV_FILE"; set +a
fi
gagal() { echo "[uji-restore] GAGAL: $*" >&2; exit 1; }
log() { echo "[uji-restore] $(date -u +%H:%M:%S) $*"; }
[[ -n "${BACKUP_PASSPHRASE:-}" ]] || gagal "BACKUP_PASSPHRASE belum diisi"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}" BACKUP_PASSPHRASE
AWS_IMAGE="amazon/aws-cli:2.27.50"
MYSQL_IMAGE="mysql:8.4"

kerja="$(mktemp -d)"
nama_container="dd-uji-restore-$$"
bersihkan() { docker rm -f "$nama_container" >/dev/null 2>&1 || true; rm -rf "$kerja"; }
trap bersihkan EXIT

aws_s3() {
  docker run --rm --network host -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
    -v "$kerja":/data "$AWS_IMAGE" s3 "$@" ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"}
}

mulai=$(date +%s)
if [[ -n "$SUMBER" && -f "$SUMBER" ]]; then
  cp "$SUMBER" "$kerja/backup.enc"
  if [[ -f "$SUMBER.sha256" ]]; then
    (cd "$(dirname "$SUMBER")" && sha256sum -c --quiet "$(basename "$SUMBER").sha256") || gagal "checksum $SUMBER tidak cocok"
  else
    log "tanpa berkas .sha256 di sebelahnya: checksum tidak dicek"
  fi
else
  [[ -n "${BACKUP_S3_BUCKET:-}" ]] || gagal "BACKUP_S3_BUCKET belum diisi"
  kunci="$SUMBER"
  if [[ -z "$kunci" ]]; then
    kunci="daily/$(aws_s3 ls "s3://$BACKUP_S3_BUCKET/daily/" | awk '{print $4}' | grep -E '\.sql\.gz\.enc$' | sort | tail -1)"
    [[ "$kunci" != "daily/" ]] || gagal "tidak ada backup di s3://$BACKUP_S3_BUCKET/daily/"
  fi
  log "unduh $kunci"
  aws_s3 cp "s3://$BACKUP_S3_BUCKET/$kunci" /data/backup.enc --only-show-errors
  aws_s3 cp "s3://$BACKUP_S3_BUCKET/$kunci.sha256" /data/backup.sha256 --only-show-errors \
    && [[ "$(awk '{print $1}' "$kerja/backup.sha256")" == "$(sha256sum "$kerja/backup.enc" | awk '{print $1}')" ]] \
    || gagal "checksum $kunci tidak cocok atau tidak ada"
fi

log "dekripsi"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$kerja/backup.enc" \
  | gunzip > "$kerja/dump.sql" || gagal "dekripsi gagal (passphrase salah atau berkas rusak)"
posisi="$(grep -m1 -oE "SOURCE_LOG_FILE='[^']+', SOURCE_LOG_POS=[0-9]+" "$kerja/dump.sql" || true)"

log "MySQL sementara"
sandi="$(openssl rand -hex 16)"
docker run -d --name "$nama_container" -e MYSQL_ROOT_PASSWORD="$sandi" -e MYSQL_DATABASE=pulih "$MYSQL_IMAGE" >/dev/null
# Siap = server final (port 3306) menerima koneksi; server sementara saat inisialisasi memakai port 0.
siap=""
for _ in $(seq 1 150); do
  if docker logs "$nama_container" 2>&1 | grep -q "ready for connections.*port: 3306"; then siap=1; break; fi
  sleep 2
done
[[ -n "$siap" ]] || gagal "MySQL sementara tidak siap dalam 5 menit"

log "impor"
docker exec -i "$nama_container" mysql -uroot -p"$sandi" pulih < "$kerja/dump.sql" 2>/dev/null || gagal "impor dump gagal"
selesai=$(date +%s)

echo
echo "Hasil latihan restore ($(date -u +%Y-%m-%d))"
echo "  sumber          : ${SUMBER:-backup harian terbaru}${kunci:+ ($kunci)}"
echo "  ukuran dump     : $(du -h "$kerja/dump.sql" | cut -f1)"
echo "  waktu pulih     : $(( selesai - mulai )) detik (unduh + dekripsi + impor)"
echo "  posisi binlog   : ${posisi:-tidak tercatat (dump tanpa --source-data)}"
echo "  isi tabel:"
for t in user pembelian paket_pelanggan pemesanan_kelas session_ledger audit_log; do
  n="$(docker exec "$nama_container" mysql -uroot -p"$sandi" -N -B -e "SELECT COUNT(*) FROM pulih.\`$t\`" 2>/dev/null || echo 'tidak ada')"
  printf '    %-16s %s\n' "$t" "$n"
done
