#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# BPS QUIZ — One-Command Initial VPS Deployment Script
# Target: Ubuntu/Debian VPS (148.230.98.125) | Domain: quiz.besibps.com
# Subsequent updates only need: git pull && docker compose up -d --build
# ==============================================================================

DOMAIN="${DOMAIN:-quiz.besibps.com}"
APP_PORT="${APP_PORT:-3010}"
NGINX_AVAIL="/etc/nginx/sites-available/${DOMAIN}"
NGINX_ENABLED="/etc/nginx/sites-enabled/${DOMAIN}"

echo ""
echo "============================================================"
echo "  BPS QUIZ — Corporate Lux VPS Deployment (${DOMAIN})"
echo "============================================================"
echo ""

# 1. Verify Docker & Docker Compose
if ! command -v docker >/dev/null 2>&1; then
  echo "❌ Docker tidak ditemukan. Install Docker terlebih dahulu."
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "❌ Docker Compose plugin tidak ditemukan (docker compose)."
  exit 1
fi

# 2. Prepare .env (idempotent — preserves existing secrets on re-run)
if [ ! -f .env ]; then
  echo "🔐 Membuat file .env baru dengan QUIZ_SIGNING_SECRET acak..."
  SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  cat > .env <<EOF
APP_PORT=${APP_PORT}
RUNTIME_MODE=vps
SQLITE_PATH=/app/data/bps-quiz.sqlite
QUIZ_SIGNING_SECRET=${SECRET}
ADMIN_USERNAME=admin
ADMIN_PASSWORD=BPSQuiz2026!
EOF
  chmod 600 .env
  echo "✅ File .env dibuat. (Penting: ubah ADMIN_PASSWORD di .env sesuai kebutuhan produksi!)"
else
  echo "✅ File .env sudah ada (dipertahankan)."
fi

# 3. Build & Start Docker Container
echo ""
echo "🐳 Membangun dan menjalankan container bps-quiz (SQLite WAL)..."
docker compose up -d --build

# 4. Wait for Container Healthcheck
echo "⏳ Menunggu aplikasi siap di http://127.0.0.1:${APP_PORT}/api/health ..."
READY=0
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" -eq 1 ]; then
  echo "✅ Aplikasi sehat:"
  curl -fsS "http://127.0.0.1:${APP_PORT}/api/health"
  echo ""
else
  echo "⚠️  Aplikasi belum merespon dalam 30 detik. Cek log dengan: docker compose logs -f"
  exit 1
fi

# 5. Configure Nginx Reverse Proxy (2,000+ concurrent micro-cache + SSE)
if command -v nginx >/dev/null 2>&1; then
  echo ""
  echo "🌐 Mengonfigurasi Nginx untuk ${DOMAIN}..."
  mkdir -p /var/cache/nginx/bps_quiz
  chown -R www-data:www-data /var/cache/nginx/bps_quiz 2>/dev/null || true

  if [ ! -f "${NGINX_AVAIL}" ]; then
    sed "s/127.0.0.1:3010/127.0.0.1:${APP_PORT}/g; s/quiz.besibps.com/${DOMAIN}/g" \
      deploy/nginx-quiz.besibps.com.conf > "${NGINX_AVAIL}"
    ln -sf "${NGINX_AVAIL}" "${NGINX_ENABLED}"
    nginx -t && systemctl reload nginx
    echo "✅ Nginx aktif untuk http://${DOMAIN}"
  else
    echo "✅ Konfigurasi Nginx ${NGINX_AVAIL} sudah ada (dipertahankan agar SSL Certbot tidak tertimpa)."
    nginx -t && systemctl reload nginx
  fi

  # 6. Auto-provision Free HTTPS (Let's Encrypt) if certbot is installed
  if command -v certbot >/dev/null 2>&1; then
    if [ ! -d "/etc/letsencrypt/live/${DOMAIN}" ]; then
      echo ""
      echo "🔒 Mengaktifkan HTTPS SSL (Certbot) untuk ${DOMAIN}..."
      certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --register-unsafely-without-email --redirect || \
        echo "⚠️  Certbot SSL dilewati (pastikan DNS A-record ${DOMAIN} -> 148.230.98.125 sudah propagasi, lalu jalankan: certbot --nginx -d ${DOMAIN})"
    else
      echo "✅ SSL HTTPS sudah aktif untuk https://${DOMAIN}"
    fi
  else
    echo "ℹ️  Certbot belum terpasang. Untuk HTTPS gratis, jalankan: apt install -y certbot python3-certbot-nginx && certbot --nginx -d ${DOMAIN}"
  fi
else
  echo "ℹ️  Nginx tidak terdeteksi di host ini. Aplikasi berjalan di http://127.0.0.1:${APP_PORT}"
fi

echo ""
echo "============================================================"
echo "  🚀 BPS QUIZ BERHASIL DI-DEPLOY!"
echo "============================================================"
echo "  Portal Peserta : https://${DOMAIN}"
echo "  Portal Admin   : https://${DOMAIN}/admin/login"
echo "  Health Check   : https://${DOMAIN}/api/health"
echo ""
echo "  Update berikutnya cukup jalankan:"
echo "    git pull && docker compose up -d --build"
echo "============================================================"
echo ""
