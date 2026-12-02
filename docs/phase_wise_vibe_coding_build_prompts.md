# Phase-Wise Build Prompts for Google Antigravity IDE

Paste these prompts sequentially into Antigravity IDE. Reference the `docs/` folder in every phase so the agent adheres strictly to the PRD, TRD, Schema, and UI/UX Spec.

---

### Phase 1: Project Scaffolding, PWA & Supabase Setup
> **Prompt:**
> Read `docs/01_PRD.md`, `docs/02_TRD.md`, and `docs/06_AI_RULES.md`.
> Initialize a React + Vite + TypeScript + Tailwind CSS project with `lucide-react`, `react-router-dom`, `@supabase/supabase-js`, and `hls.js`.
> Configure `vite-plugin-pwa` for a dark-themed standalone PWA (`#111315`).
> Set up global CSS in `src/index.css` with `100dvh` locking, `overscroll-behavior-y: none`, tabular-nums utility, and custom floating-emoji keyframe animations.
> Create `src/types/database.ts` matching `docs/03_DATABASE_SCHEMA.md` and `src/lib/supabase.ts`.
> Set up React Router routes in `src/App.tsx` for `/`, `/meet/:slug`, and `/host/:slug`.

---

### Phase 2: Room Creator (`/`) & Pre-Join Lobby (`/meet/:slug`)
> **Prompt:**
> Read `docs/01_PRD.md` (Sections 3.1–3.2) and `docs/04_UI_UX_SPEC.md`.
> 1. Build the Home Room Creator page (`src/pages/Home.tsx`) allowing hosts to create a room in Supabase `rooms` table (Title, Slug, Stream URL, `base_offset` default 315, `host_pin`) and copy both Attendee and Host Studio links.
> 2. Build the Pre-Join Lobby component (`src/components/PreJoinLobby.tsx`) used inside `/meet/:slug`. Include a Google Meet-style dark camera/mic preview card, Display Name input, avatar stack showing `"{syncedCount} people are already in this call"`, and a `"Join Now"` button with a 1.5s `"Connecting to encrypted room..."` transition state that inserts the user into Supabase `participants`.

---

### Phase 3: Main Conference Room, 300+ Sync Engine & Hybrid Chat
> **Prompt:**
> Read `docs/02_TRD.md` (Sections 2.1–2.2) and `docs/04_UI_UX_SPEC.md`.
> Build the Main Conference Room (`src/pages/MeetingRoom.tsx`) with:
> 1. **Stealth Synced Counter Hook (`src/hooks/useSyncedViewers.ts`):** Combine `rooms.base_offset` (Realtime UPDATE), Supabase Presence count, and a deterministic 10-second time-bucket variance (`-3` to `+5`) so all clients see the exact same number simultaneously.
> 2. **Video Stage (`src/components/VideoStage.tsx`):** Support HLS (`.m3u8` via `hls.js`) and clean masked iframe embeds, plus a compact `"+{total - 3} others"` Google Meet-style overflow tile and the floating dismissible `PinnedBanner`.
> 3. **Bottom Control Dock (`src/components/ControlDock.tsx`):** Mic (muted by host), Camera, Raise Hand, Floating Reactions (Supabase Realtime Broadcast), Chat toggle, Participants toggle, and Red Leave button.
> 4. **Responsive Panels:** Render `ChatPanel` (Supabase Realtime `messages`) and `ParticipantsPanel` (Host + real users + 320+ realistic generated Bangladeshi & international virtual names with search & pagination) as a right sidebar on Desktop (`>= 1024px`) and as a slide-up Bottom Sheet on Mobile (`< 1024px`).

---

### Phase 4: Secret Host Control Studio (`/host/:slug`)
> **Prompt:**
> Read `docs/01_PRD.md` (Section 3.6).
> Build the PIN-protected Secret Host Control Studio (`src/pages/HostStudio.tsx`) at `/host/:slug`.
> Once unlocked with `rooms.host_pin`, provide:
> 1. **Live Viewer Count Controller:** Range slider (50 to 1000) + `-5`, `+5`, `+10` quick buttons updating `rooms.base_offset` in Supabase.
> 2. **Ghost Chat Pusher:** Inputs for Sender Name (with a "Random Virtual Name" generator button), Role (`attendee` / `host`), and Message text to insert into `messages`.
> 3. **Reaction Storm:** Quick buttons to broadcast 3–6 floating emojis to the room's Realtime Broadcast channel.
> 4. **Pinned Offer Broadcaster:** Form to set, update, or clear `rooms.pinned_banner` (`text`, `cta_label`, `cta_url`) live.

---

### Phase 5: Native Mobile Polish & CapacitorJS APK Readiness
> **Prompt:**
> Read `docs/02_TRD.md` (Section 2.3).
> 1. Create a `useWakeLock` hook using the Screen Wake Lock API and activate it inside `MeetingRoom.tsx`.
> 2. Add a dismissible `"Install App"` smart banner for mobile web users using `beforeinstallprompt`.
> 3. Add `capacitor.config.ts` configured for Android (`com.meetpulse.app`) and a template `public/.well-known/assetlinks.json` for Deep Linking.