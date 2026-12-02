# MeetPulse

Dark-themed live conferencing and webinar studio built with React, TypeScript, Tailwind CSS, Supabase Realtime, HLS.js, PWA (`vite-plugin-pwa`), and CapacitorJS (Android APK ready).

## Quick Start (Local Demo Mode)

```bash
npm install
npm run dev
```

Without Supabase keys configured, MeetPulse automatically runs in **Local Demo Mode** with cross-tab sync (`localStorage` + `BroadcastChannel`):
- **Room Creator:** `http://127.0.0.1:5173/`
- **Attendee Demo Room:** `http://127.0.0.1:5173/meet/demo`
- **Secret Host Control Studio:** `http://127.0.0.1:5173/host/demo` (Default PIN: `1234`)

## Connect Production Supabase

1. Open your Supabase project → **SQL Editor** and run [supabase/migrations/001_initial_schema.sql](./supabase/migrations/001_initial_schema.sql).
2. Update [.env](./.env) with your project credentials:
   ```env
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
   ```
3. Restart `npm run dev` (or rebuild with `npm run build`). MeetPulse automatically switches from Local Demo Mode to live Supabase PostgreSQL & Realtime.

## Deploy to Cloudflare Pages

- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variables:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- SPA routing is preconfigured via [wrangler.jsonc](./wrangler.jsonc) (`not_found_handling: "single-page-application"`).

## Build Native Android APK (CapacitorJS)

1. Install the Android platform package and add the native project:
   ```bash
   npm install @capacitor/android
   npm run build
   npx cap add android
   npx cap sync android
   ```
2. **Configure Android App Links (Deep Linking):**
   - Replace `REPLACE_WITH_YOUR_ANDROID_SIGNING_KEY_SHA256_FINGERPRINT` in [public/.well-known/assetlinks.json](./public/.well-known/assetlinks.json) with your release keystore SHA-256 fingerprint.
   - Add an `<intent-filter android:autoVerify="true">` inside `android/app/src/main/AndroidManifest.xml` for `https://meet.yourdomain.com/meet/*`.
3. Open in Android Studio to sign and build the APK/AAB:
   ```bash
   npx cap open android
   ```
