#!/usr/bin/env bash
# Backup database produksi ke penyimpanan offsite (S3-kompatibel), terenkripsi. Aturan 14: PITR, LTR, DR.
#
#   scripts/ops/backup-offsite.sh full     # dump penuh harian (+ salinan bulanan tiap tanggal 1)
#   scripts/ops/backup-offsite.sh binlog   # kirim binlog yang sudah tertutup (untuk PITR), tiap jam
#
# Dijalankan di server produksi dari folder repo (tempat docker-compose.yml). Konfigurasi dan rahasia dibaca
# dari BACKUP_ENV_FILE (bawaan /etc/dailydose/backup.env, chmod 600, bukan di repo):
#   BACKUP_S3_BUCKET       nama bucket offsite (wajib)
#   BACKUP_S3_ENDPOINT     endpoint S3-kompatibel bila bukan AWS (mis. R2, Wasabi, MinIO)
#   AWS_ACCESS_KEY_ID      kunci akses bucket (wajib)
#   AWS_SECRET_ACCESS_KEY  rahasia akses bucket (wajib)
#   AWS_DEFAULT_REGION     bawaan auto
#   BACKUP_PASSPHRASE      kunci enkripsi AES-256 (wajib); simpan juga di tempat aman di luar server
#   BACKUP_DIR             salinan lokal, bawaan /var/backups/dailydose (dihapus setelah 7 hari)
#   COMPOSE                perintah compose, bawaan "docker compose"
# Kata sandi database tidak pernah ditulis di sini: dibaca dari variabel container mysql.
# Retensi offsite diatur dengan lifecycle rule bucket: daily/ 35 hari, binlog/ 35 hari, monthly/ 3 tahun.
set -euo pipefail
umask 077

MODE="${1:-}"
ENV_FILE="${BACKUP_ENV_FILE:-/etc/dailydose/backup.env}"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; source "$ENV_FILE"; set +a
fi

gagal() { echo "[backup] GAGAL: $*" >&2; exit 1; }
log() { echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

[[ "$MODE" == "full" || "$MODE" == "binlog" ]] || gagal "pakai: $0 full|binlog"
for v in BACKUP_S3_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY BACKUP_PASSPHRASE; do
  [[ -n "${!v:-}" ]] || gagal "$v belum diisi di $ENV_FILE"
done
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}" BACKUP_PASSPHRASE
BACKUP_DIR="${BACKUP_DIR:-/var/backups/dailydose}"
COMPOSE="${COMPOSE:-docker compose}"
AWS_IMAGE="amazon/aws-cli:2.27.50"
mkdir -p "$BACKUP_DIR/binlog"
chmod 700 "$BACKUP_DIR"

sql() { $COMPOSE exec -T mysql sh -c "exec mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" -N -B -e \"$1\"" 2>/dev/null; }

enkripsi() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE; }

# Unggah satu berkas dari BACKUP_DIR ke s3://bucket/<tujuan> memakai container aws-cli (tanpa instalasi di server).
unggah() {
  local relatif="$1" tujuan="$2"
  docker run --rm --network host \
    -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
    -v "$BACKUP_DIR":/data:ro "$AWS_IMAGE" \
    s3 cp "/data/$relatif" "s3://$BACKUP_S3_BUCKET/$tujuan" --only-show-errors \
    ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"}
}

if [[ "$MODE" == "full" ]]; then
  stempel="$(date -u +%Y%m%dT%H%M%SZ)"
  berkas="dailydose_${stempel}.sql.gz.enc"
  log "dump penuh -> $berkas"
  # --source-data=2 mencatat posisi binlog di kepala dump: titik awal replay PITR.
  $COMPOSE exec -T mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --quick \
      --routines --triggers --events --source-data=2 --flush-logs --set-gtid-purged=OFF "$MYSQL_DATABASE"' 2>/dev/null \
    | gzip -9 | enkripsi > "$BACKUP_DIR/$berkas.part" || gagal "mysqldump gagal"
  [[ -s "$BACKUP_DIR/$berkas.part" ]] || gagal "hasil dump kosong"
  mv "$BACKUP_DIR/$berkas.part" "$BACKUP_DIR/$berkas"
  (cd "$BACKUP_DIR" && sha256sum "$berkas" > "$berkas.sha256")
  unggah "$berkas" "daily/$berkas" || gagal "unggah $berkas"
  unggah "$berkas.sha256" "daily/$berkas.sha256" || gagal "unggah checksum"
  if [[ "$(date -u +%d)" == "01" ]]; then
    unggah "$berkas" "monthly/$berkas" || gagal "unggah salinan bulanan"
    unggah "$berkas.sha256" "monthly/$berkas.sha256" || gagal "unggah checksum bulanan"
  fi
  find "$BACKUP_DIR" -maxdepth 1 -name 'dailydose_*.sql.gz.enc*' -mtime +7 -delete
  log "selesai: $(du -h "$BACKUP_DIR/$berkas" | cut -f1) terunggah ke daily/$berkas"
  exit 0
fi

# MODE binlog: tutup binlog aktif lalu kirim semua binlog tertutup yang belum pernah terkirim.
sql "FLUSH BINARY LOGS" || gagal "FLUSH BINARY LOGS gagal"
mapfile -t semua < <(sql "SHOW BINARY LOGS" | awk '{print $1}')
(( ${#semua[@]} > 1 )) || { log "belum ada binlog tertutup"; exit 0; }
catatan="$BACKUP_DIR/binlog/terkirim.txt"
touch "$catatan"
terkirim=0
for nama in "${semua[@]:0:${#semua[@]}-1}"; do
  grep -qx "$nama" "$catatan" && continue
  $COMPOSE cp "mysql:/var/lib/mysql/$nama" "$BACKUP_DIR/binlog/$nama" >/dev/null || gagal "salin $nama"
  gzip -9 -c "$BACKUP_DIR/binlog/$nama" | enkripsi > "$BACKUP_DIR/binlog/$nama.gz.enc"
  rm -f "$BACKUP_DIR/binlog/$nama"
  unggah "binlog/$nama.gz.enc" "binlog/$nama.gz.enc" || gagal "unggah $nama"
  echo "$nama" >> "$catatan"
  rm -f "$BACKUP_DIR/binlog/$nama.gz.enc"
  terkirim=$((terkirim + 1))
done
log "binlog terkirim: $terkirim"
