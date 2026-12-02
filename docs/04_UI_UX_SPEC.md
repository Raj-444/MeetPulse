# UI/UX Design Specification: MeetPulse

## 1. Visual Identity & Color Palette
Inspired by Google Meet Dark Mode and modern conferencing studios:

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#111315` | Main background behind video stage |
| `--bg-surface` | `#1e2024` | Cards, Sidebar, Bottom Sheet, Pre-join container |
| `--bg-elevated` | `#2c2f36` | Control dock buttons, input fields, borders |
| `--accent-primary` | `#3b82f6` | Join Now button, Send button, Active tab indicator |
| `--accent-host` | `#10b981` | Host badge, Host chat border, CTA Offer button |
| `--accent-danger` | `#ef4444` | Leave Call button, Pulsing LIVE dot, Muted icon |
| `--text-primary` | `#f8fafc` | Titles, participant names, chat messages |
| `--text-secondary` | `#94a3b8` | Timestamps, subtitles, muted labels |

---

## 2. Typography
- **Font Family:** `Inter`, system-ui, `-apple-system`, sans-serif.
- **Meeting Title:** `16px–18px`, SemiBold (`600`).
- **Live Counter Pill:** `13px`, Bold (`700`), tabular-nums (`font-variant-numeric: tabular-nums`) so numbers don't jitter when updating.
- **Chat Messages:** `14px`, Regular (`400`), line-height `1.45`.

---

## 3. Responsive Layout Blueprint

### Desktop (`>= 1024px`)
- **Top Bar (`h-14`):** Left = Meeting Title + `LIVE` pulsing dot; Right = Participant Count Pill (`Users` icon + `324`).
- **Middle Area (`flex-1 flex overflow-hidden`):**
  - **Left/Center Stage (`flex-1 relative p-4`):** 16:9 responsive video player centered, with a compact floating tile in the bottom-right showing `"+321 others"` with 3 overlapping mini avatars.
  - **Right Panel (`w-[340px] border-l border-[#2c2f36]`):** Smoothly slides in/out when Chat or Participants is toggled.
- **Bottom Control Dock (`h-[72px]`):** Centered floating rounded-full bar containing Mic, Cam, Raise Hand, React (opens mini emoji popover), Chat (with unread badge), Participants (with count badge), and Red Leave button.

### Mobile & Android APK (`< 1024px`)
- **Full-Bleed Stage:** `h-[100dvh]` container. Video fills available center space.
- **Slide-Up Bottom Sheet:** Tapping `Chat` or `Participants` opens a `75dvh` rounded-t-2xl sheet from the bottom with a drag handle bar, dark backdrop overlay, and close button.
- **Compact Control Dock:** Evenly spaced touch-friendly circular buttons (`min-w-[44px] min-h-[44px]`) pinned safely above mobile gesture bars (`pb-safe`).

---

## 4. Micro-Interactions
- **Floating Emojis:** When triggered (by user or broadcast), emojis spawn at random horizontal offsets (`10%–85%`) from the bottom, float upward `250px` with slight horizontal sway, and fade out over `2.2s`.
- **Pinned Banner:** Slides in from bottom-left with glassmorphic background (`bg-[#1e2024]/90 backdrop-blur-md border border-emerald-500/40`).