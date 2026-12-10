# BPS QUIZ — Corporate Lux Realtime Online Quiz Platform

Platform kuis interaktif berkelas **Corporate Luxury** berbasis **Next.js 15 (App Router)** — tanpa database tradisional (**Zero-DB**), dirancang untuk **2.000+ peserta simultan tanpa lag**, dan kompatibel penuh untuk deploy di **Vercel** maupun **VPS**.

## Fitur Utama
- **Hybrid Mode:** Live Host-Led (Layar Panggung 16:9 + HP Peserta serentak) & Self-Paced / Exam Mode.
- **5 Tipe Soal Teks:** Pilihan Ganda Tunggal, Pilihan Ganda Kompleks, Benar/Salah, Isian Singkat (multi-sinonim), dan Polling Audiens.
- **Quiz Studio (Tanpa DB):** Visual editor, upload logo instansi (auto-kompresi < 150 KB), Import/Export **Excel (`.xlsx`)**, **CSV**, dan **JSON**, serta 3 paket preset bawaan.
- **Keamanan Enterprise:** Kunci jawaban terisolasi di server, HMAC-SHA256 token signing, Whitelist NIP/Email (1 sesi aktif per NIP + auto-reconnect), Lock Room, Kick Player, Profanity Filter, dan Tab-Switch Telemetry.
- **Laporan Pasca-Acara:** Ekspor laporan Excel 3-Sheet (*Leaderboard*, *Analitik Soal*, *Detail Jawaban*) & CSV sebelum sesi berakhir (TTL 24 jam).

---

## Portal Terpisah & Keamanan Berlapis
- **Portal Peserta (`/`)**: Gerbang akses eksklusif — pengunjung wajib memasukkan **PIN Ruangan (6 digit)** + **Kode Validator** resmi dari Admin sebelum dapat melihat atau masuk ke kuis (meskipun mengetahui domain/URL langsung).
- **Portal Admin (`/admin/login` → `/admin`)**: Login terpisah berbasis HttpOnly `HMAC-SHA256` Cookie. Melindungi `/admin`, `/studio`, `/host/*`, dan API pembuatan room (`POST /api/rooms`).
  - Default kredensial lokal (wajib diubah di produksi via `.env`): `ADMIN_USERNAME=admin`, `ADMIN_PASSWORD=BPSQuiz2026!`.

## Panduan Deployment

### Opsi 1: Deploy di Vercel (Direkomendasikan untuk 2.000+ Peserta)
1. Push repository ini ke GitHub dan import di [Vercel](https://vercel.com).
2. Di Vercel Dashboard → **Storage / Marketplace**, tambahkan **Upstash Redis** (1 klik, tier gratis/pay-as-you-go — otomatis mengisi `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`).
3. Tambahkan environment variable:
   - `QUIZ_SIGNING_SECRET`: string acak 64 karakter (`openssl rand -hex 32`)
   - `HOST_MASTER_PASSCODE` *(opsional)*: passcode agar hanya panitia yang dapat membuat room.
4. Deploy! Endpoint `/api/rooms/[pin]/state` otomatis memanfaatkan **Vercel Edge CDN (`s-maxage=1`)** sehingga 2.000+ peserta hanya menghasilkan ~1–2 hit/detik ke origin.

### Opsi 2: Deploy di VPS (Docker / Node.js)
- **Dengan Docker + Redis (Skala Besar):**
  ```bash
  docker compose up -d --build
  ```
- **Single-Node VPS Tanpa Redis (Zero Dependencies — Built-in Memory Engine):**
  ```bash
  npm ci
  npm run build
  RUNTIME_MODE=vps QUIZ_SIGNING_SECRET=your-secret npm run start
  ```
  Pada mode `RUNTIME_MODE=vps`, aplikasi otomatis mengaktifkan **Server-Sent Events (SSE)** untuk push sub-50ms.

---

## Pengembangan & Pengujian Lokal
```bash
npm install
npm run dev       # Jalankan development server di http://localhost:3000
npm run test      # Jalankan unit test (scoring, security, 2000-player concurrency)
npm run build     # Verifikasi production build & TypeScript
```

Untuk menguji simulasi **2.000 peserta HTTP secara bersamaan**:
```bash
npm run build && npm run start
# Di terminal lain:
node scripts/load-test.mjs --url http://localhost:3000 --players 2000
```
