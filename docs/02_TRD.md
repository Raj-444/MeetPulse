# Technical Requirements Document (TRD): MeetPulse

## 1. System Architecture & Tech Stack
- **Frontend Framework:** React 18+ (Vite) with TypeScript
- **Styling & Icons:** Tailwind CSS + Lucide React
- **Routing:** React Router DOM v6
- **Backend & Realtime:** Supabase (PostgreSQL, Realtime Postgres Changes, Realtime Presence, Realtime Broadcast)
- **Video Playback:** `hls.js` for `.m3u8` streams (Cloudflare Stream / Bunny Stream) + clean masked iframe fallback
- **PWA Support:** `vite-plugin-pwa` (Workbox Service Worker + Web App Manifest)
- **Native Android Wrapper:** CapacitorJS (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`)
- **Hosting:** Cloudflare Pages (Edge CDN, HTTPS, zero-config SPA routing)

---

## 2. Core Engineering Mechanisms

### 2.1 Stealth Synced Viewer Counter Formula
To prevent detection via DevTools or page refreshes, the displayed viewer count is never randomly generated per client. Instead, it uses a **deterministic time-bucket variance** combined with live database state:

$$\text{DisplayedCount} = \text{base\_offset} + \text{real\_presence\_count} + \text{variance}(T_{10s})$$

Where:
- $\text{base\_offset}$: Stored in `rooms.base_offset` in Supabase, updated live via Realtime Postgres Changes.
- $\text{real\_presence\_count}$: Count of active WebSocket clients tracked via `supabase.channel('room:' + slug).presenceState()`.
- $T_{10s} = \lfloor \text{Date.now()} / 10000 \rfloor$: A 10-second epoch bucket.
- $\text{variance}(T_{10s})$: A deterministic hash function mapping $T_{10s}$ and `room.id` to an integer between $-3$ and $+5$.

**Result:** Every connected client worldwide calculates the exact same number at the exact same 10-second interval, and refreshing the page preserves the exact count.

### 2.2 Supabase Realtime Channel Architecture
Each active room uses a single multiplexed Supabase Realtime channel (`room:${slug}`):
1. **Presence:** Tracks real connected users (`user_id`, `display_name`, `joined_at`).
2. **Postgres Changes (`rooms`):** Listens for `UPDATE` events filtered by `id=eq.${roomId}` to instantly sync `base_offset`, `is_live`, and `pinned_banner`.
3. **Postgres Changes (`messages`):** Listens for `INSERT` events filtered by `room_id=eq.${roomId}` to append new chat messages.
4. **Broadcast (`reaction`):** Ephemeral pub/sub events (`{ emoji: '👏', count: 1 }`) for floating emoji animations without polluting the database.

### 2.3 Mobile App & CapacitorJS Configuration
- **Viewport Locking:** Use `h-[100dvh] w-screen overflow-hidden` on the root conference container.
- **Disable Pull-to-Refresh:** Apply `overscroll-behavior-y: none;` on `html, body`.
- **Screen Wake Lock:** Request `navigator.wakeLock.request('screen')` on entering the conference room; re-acquire on `visibilitychange` if the tab returns to focus; release on unmount/leave.
- **Deep Linking (Android App Links):**
  - Host `public/.well-known/assetlinks.json` on Cloudflare Pages with the Android app's SHA-256 signing fingerprint.
  - Configure `AndroidManifest.xml` intent filters for `https://meet.yourdomain.com/meet/*` so tapping a shared link opens the installed APK directly.

---

## 3. Security & Privacy Considerations
- **Host Studio Gate:** `/host/:slug` verifies `host_pin` against the room record before rendering controls.
- **Row Level Security (RLS):** Enabled on all Supabase tables. Attendees can read rooms/messages/participants and insert their own messages/participant rows.
- **Zero Branding Leaks:** Video embeds must disable context menus (`onContextMenu={(e) => e.preventDefault()}`) and mask third-party overlays.