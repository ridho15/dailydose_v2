#!/usr/bin/env bash
# PITR (aturan 14): pulihkan database ke satu titik waktu dari backup penuh + binlog di bucket offsite.
# Hasilnya berkas dump baru (pulih_<titik>.sql.gz) yang SIAP DIPERIKSA; database produksi tidak disentuh.
#
#   scripts/ops/pulih-titik-waktu.sh "2026-11-30 09:41:00" [daily/<backup>.sql.gz.enc]
#
# Titik waktu dalam UTC (WIB dikurangi 7 jam), misalnya sesaat sebelum data terhapus. Tanpa argumen kedua,
# dipakai backup harian terakhir yang dibuat SEBELUM titik itu. Membaca BACKUP_ENV_FILE yang sama dengan
# backup-offsite.sh. Langkah memasang hasilnya ke produksi ada di docs/sdlc/03-DR-RUNBOOK.md.
set -euo pipefail
umask 077

TITIK="${1:-}"
KUNCI="${2:-}"
ENV_FILE="${BACKUP_ENV_FILE:-/etc/dailydose/backup.env}"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; source "$ENV_FILE"; set +a
fi
gagal() { echo "[pitr] GAGAL: $*" >&2; exit 1; }
log() { echo "[pitr] $(date -u +%H:%M:%S) $*"; }
[[ "$TITIK" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}:[0-9]{2}$ ]] || gagal "pakai: $0 \"YYYY-MM-DD HH:MM:SS\" (UTC) [daily/<backup>]"
for v in BACKUP_S3_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY BACKUP_PASSPHRASE; do
  [[ -n "${!v:-}" ]] || gagal "$v belum diisi di $ENV_FILE"
done
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}" BACKUP_PASSPHRASE
AWS_IMAGE="amazon/aws-cli:2.27.50"
MYSQL_IMAGE="mysql:8.4"
# Image resmi mysql:8.4 tidak memuat mysqlbinlog; versi Percona 8.4 yang sama dipakai hanya untuk membaca binlog.
BINLOG_IMAGE="percona/percona-server:8.4.11-12"
HASIL_DIR="${BACKUP_DIR:-/var/backups/dailydose}/pitr"
mkdir -p "$HASIL_DIR"

kerja="$(mktemp -d)"
nama_container="dd-pitr-$$"
bersihkan() { docker rm -f "$nama_container" >/dev/null 2>&1 || true; rm -rf "$kerja"; }
trap bersihkan EXIT
aws_s3() {
  docker run --rm --network host -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
    -v "$kerja":/data "$AWS_IMAGE" s3 "$@" ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"}
}
buka() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$1" | gunzip; }

# 1. Backup penuh terakhir sebelum titik waktu (nama berkas memuat stempel UTC).
if [[ -z "$KUNCI" ]]; then
  batas="$(date -u -d "$TITIK" +%Y%m%dT%H%M%SZ)"
  nama="$(aws_s3 ls "s3://$BACKUP_S3_BUCKET/daily/" | awk '{print $4}' | grep -E '^dailydose_.*\.sql\.gz\.enc$' \
    | awk -v b="dailydose_$batas" '$0 < b' | sort | tail -1)"
  [[ -n "$nama" ]] || gagal "tidak ada backup harian sebelum $TITIK"
  KUNCI="daily/$nama"
fi
log "backup dasar: $KUNCI"
aws_s3 cp "s3://$BACKUP_S3_BUCKET/$KUNCI" /data/dasar.enc --only-show-errors
buka "$kerja/dasar.enc" > "$kerja/dasar.sql" || gagal "dekripsi backup gagal"
read -r file_awal pos_awal < <(grep -m1 -oE "SOURCE_LOG_FILE='[^']+', SOURCE_LOG_POS=[0-9]+" "$kerja/dasar.sql" \
  | sed -E "s/SOURCE_LOG_FILE='([^']+)', SOURCE_LOG_POS=([0-9]+)/\1 \2/") || gagal "backup tanpa posisi binlog"
log "replay binlog mulai $file_awal posisi $pos_awal sampai $TITIK UTC"

# 2. Binlog dari posisi backup sampai yang terakhir terkirim.
mkdir -p "$kerja/binlog"
mapfile -t binlog < <(aws_s3 ls "s3://$BACKUP_S3_BUCKET/binlog/" | awk '{print $4}' | sed -n 's/\.gz\.enc$//p' \
  | sort | awk -v a="$file_awal" '$0 >= a')
(( ${#binlog[@]} > 0 )) || gagal "binlog $file_awal belum ada di bucket (jalankan backup binlog dulu)"
[[ "${binlog[0]}" == "$file_awal" ]] || gagal "binlog $file_awal hilang dari bucket; PITR tidak bisa dijamin"
for b in "${binlog[@]}"; do
  aws_s3 cp "s3://$BACKUP_S3_BUCKET/binlog/$b.gz.enc" "/data/binlog/$b.gz.enc" --only-show-errors
  buka "$kerja/binlog/$b.gz.enc" > "$kerja/binlog/$b" || gagal "dekripsi $b gagal"
done

# 3. Pulihkan di MySQL sementara: impor dump, lalu replay binlog sampai titik waktu.
sandi="$(openssl rand -hex 16)"
docker run -d --name "$nama_container" -e TZ=UTC -e MYSQL_ROOT_PASSWORD="$sandi" "$MYSQL_IMAGE" >/dev/null
siap=""
for _ in $(seq 1 150); do
  if docker logs "$nama_container" 2>&1 | grep -q "ready for connections.*port: 3306"; then siap=1; break; fi
  sleep 2
done
[[ -n "$siap" ]] || gagal "MySQL sementara tidak siap dalam 5 menit"
db="$(grep -m1 -oE '^-- Host: .*Database: [A-Za-z0-9_]+' "$kerja/dasar.sql" | sed -E 's/.*Database: //')"
[[ -n "$db" ]] || gagal "nama database tidak terbaca dari backup"
docker exec "$nama_container" mysql -uroot -p"$sandi" -e "CREATE DATABASE \`$db\`" 2>/dev/null
docker exec -i "$nama_container" mysql -uroot -p"$sandi" "$db" < "$kerja/dasar.sql" 2>/dev/null || gagal "impor backup gagal"
# Binlog -> SQL sampai titik waktu (--skip-gtids: produksi memakai GTID, dump dibuat tanpa GTID). Galat tidak
# disembunyikan: replay yang diam-diam gagal membuat hasil PITR tampak benar padahal tidak.
for i in "${!binlog[@]}"; do
  mulai=()
  (( i == 0 )) && mulai=(--start-position="$pos_awal")
  docker run --rm --user "$(id -u):$(id -g)" -e TZ=UTC -v "$kerja/binlog":/binlog:ro --entrypoint mysqlbinlog "$BINLOG_IMAGE" \
    --skip-gtids --stop-datetime="$TITIK" "${mulai[@]}" "/binlog/${binlog[$i]}" >> "$kerja/replay.sql" \
    || gagal "membaca ${binlog[$i]} gagal"
done
if ! keluaran="$(docker exec -i "$nama_container" sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" $db" \
    < "$kerja/replay.sql" 2>&1)"; then
  gagal "replay binlog gagal: $(grep -v 'Using a password' <<<"$keluaran" | head -5)"
fi
log "replay: $(grep -c '^# at ' "$kerja/replay.sql" || true) event dibaca"

# 4. Hasil: dump database pada titik waktu itu.
hasil="$HASIL_DIR/pulih_$(date -u -d "$TITIK" +%Y%m%dT%H%M%SZ).sql.gz"
docker exec "$nama_container" sh -c "mysqldump -uroot -p\"\$MYSQL_ROOT_PASSWORD\" --single-transaction --routines --triggers --events --set-gtid-purged=OFF $db" 2>/dev/null \
  | gzip -9 > "$hasil" || gagal "dump hasil gagal"
echo
echo "Database $db dipulihkan ke $TITIK UTC -> $hasil"
for t in user pembelian paket_pelanggan pemesanan_kelas session_ledger audit_log; do
  n="$(docker exec "$nama_container" mysql -uroot -p"$sandi" -N -B -e "SELECT COUNT(*) FROM \`$db\`.\`$t\`" 2>/dev/null || echo 'tidak ada')"
  printf '    %-16s %s\n' "$t" "$n"
done
