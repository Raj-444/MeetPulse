# Product Requirements Document (PRD): MeetPulse

## 1. Executive Summary
**MeetPulse** is a modern, dark-themed web conferencing and live webinar platform designed as a sleek alternative to Zoom and Google Meet. It runs seamlessly across **Desktop Web, Mobile Web (PWA), and Native Android APK (via CapacitorJS)** from a single codebase.

Hosts can generate clean, shareable meeting links (e.g., `meet.yourdomain.com/meet/vip-session`) and run live or simulated-live sessions. The platform features a server-synced **300+ active participant engine**, a **hybrid real-time chat** (blending real attendees with host-triggered/scheduled messages), live floating reactions, and a **Secret Host Control Studio**—ensuring high social proof and an authentic, undetectable conferencing experience.

---

## 2. Target Personas
1. **Attendee (Participant):**
   - Receives a meeting link via WhatsApp, Messenger, or Email.
   - Opens the link on a browser or directly in the installed MeetPulse Android app (via Deep Linking).
   - Sees a realistic pre-join lobby with active participant avatars and count, joins the room, watches the stream, asks questions in chat, sends reactions, and clicks pinned offer banners.
2. **Host / Admin:**
   - Creates custom meeting rooms and shares attendee links.
   - Accesses the PIN-protected **Secret Host Studio** (`/host/:slug`) from a second tab or mobile device.
   - Dynamically adjusts the live viewer count smoothly, pushes realistic messages under virtual participant names, triggers emoji reaction waves, and broadcasts pinned CTA banners in real time.

---

## 3. Core Functional Requirements

### 3.1 Room Management & Dynamic Links (`/`)
- Create new meeting rooms with:
  - Meeting Title
  - Custom URL Slug (auto-formatted, unique)
  - Video Stream URL (HLS `.m3u8`, Cloudflare Stream, WebRTC, or clean embed)
  - Initial `base_offset` (default: `315`)
  - 4-digit `host_pin` for Host Studio access
- Instant copy buttons for both **Attendee Meeting Link** and **Secret Host Studio Link**.

### 3.2 Pre-Join Lobby (`/meet/:slug`)
- Google Meet-style dark pre-join interface.
- Live local camera/microphone preview with toggle switches (gracefully handles denied permissions).
- Display Name input field (required to join).
- **Social Proof Indicator:** Avatar stack (4–5 overlapping avatars) + live synced badge: `"318 people are already in this call"`.
- `"Join Now"` button triggers a 1.5-second `"Connecting to encrypted room..."` transition state before entering the stage.

### 3.3 Main Conference Stage (`/meet/:slug`)
- **Top Header:** Meeting title, pulsing red `REC` / `LIVE` indicator, and synced participant counter pill (e.g., `324`).
- **Video Stage:** Clean, zero-branding video player supporting HLS/WebRTC/clean embeds. Displays a Google Meet-style compact overflow tile (`"+321 others"`) alongside the speaker view.
- **Floating Pinned Banner:** Dismissible offer/announcement card at the bottom-left of the video stage, updated live by the host.
- **Bottom Control Dock:**
  - `Mic` (locked/muted by host with tooltip)
  - `Camera` (toggle)
  - `Raise Hand` (toggles hand status in participant list)
  - `Reactions` (👏, ❤️, 🔥, 👍 — floats upward across all connected screens)
  - `Chat` (toggles Chat Sidebar on desktop / Bottom Sheet on mobile)
  - `Participants` (toggles Participants Sidebar on desktop / Bottom Sheet on mobile)
  - `Leave` (red pill button, returns to a clean "You left the meeting" screen)

### 3.4 Synced 300+ Participant Engine
- **No Hardcoded Frontend Numbers:** Count is always computed from `rooms.base_offset` + real Supabase Presence count + deterministic time-bucket variance.
- **Participants Panel:** Searchable list displaying:
  1. **Host** (pinned at top with Emerald Host badge)
  2. **Real Joined Attendees** (marked live)
  3. **300+ Virtual Participants** (paginated/virtualized list of realistic Bangladeshi & international names with muted mic icons and occasional raised hands).

### 3.5 Hybrid Real-Time Chat
- Single unified Supabase Realtime stream for both real attendees and host-pushed/scheduled messages.
- Host messages are visually distinct with an Emerald left border and `Host` badge.
- Auto-scrolls to newest messages with a `"New messages"` jump button if the user scrolls up.

### 3.6 Secret Host Control Studio (`/host/:slug`)
- Protected by `host_pin` gate.
- **Viewer Count Controller:** Smooth slider + quick `-5`, `+5`, `+10` buttons updating `rooms.base_offset` in real time.
- **Ghost Chat Pusher:** Send messages as any custom name (with a "Pick Random Virtual Name" button) or as `Host`.
- **Reaction Storm Trigger:** One-click buttons to broadcast bursts of 3–6 floating emojis to all attendees.
- **Pinned Banner Broadcaster:** Live form to publish, update, or clear the floating CTA banner (Text, Button Label, Target URL).

---

## 4. Non-Functional Requirements
- **Stealth & Consistency:** Two users opening the same room on different devices must see the exact same viewer count at the exact same second. Refreshing the browser must never reset the count.
- **Mobile-First App Feel:** `100dvh` locked viewport, disabled pull-to-refresh, Screen Wake Lock during active sessions, and native slide-up Bottom Sheets on viewports `< 1024px`.
- **Performance:** Virtualized participant list so rendering 350+ names causes zero frame drops on low-end Android devices.