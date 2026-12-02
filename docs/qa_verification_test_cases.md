# QA & Verification Test Cases: MeetPulse

| Test ID | Category | Test Scenario | Steps to Execute | Expected Result |
| :--- | :--- | :--- | :--- | :--- |
| **TC-01** | **Global Sync** | Multi-device viewer count sync | Open `/meet/demo` simultaneously on Desktop Chrome and Mobile Safari/Chrome. | Both devices display the exact same viewer count and increment/decrement identically every 10 seconds. |
| **TC-02** | **Stealth** | Page refresh persistence | While inside `/meet/demo`, press `F5` / Refresh. | Viewer count does not reset to a hardcoded starting number; it resumes the exact server-synced count. |
| **TC-03** | **Host Control** | Live `base_offset` update | Open `/host/demo`, unlock with PIN, and slide `base_offset` from `312` to `360`. | All connected attendee screens update to `360+` within 1 second without refreshing. |
| **TC-04** | **Hybrid Chat** | Real + Ghost message blend | Send a message as an attendee, then push a message as "Rahat" from Host Studio. | Both messages appear seamlessly in the same chat stream with identical styling and timestamps. |
| **TC-05** | **Host Badge** | Host message highlighting | Push a message with role `host` from Host Studio. | Message renders with an Emerald left border and `Host` badge on all attendee screens. |
| **TC-06** | **Reactions** | Realtime emoji broadcast | Trigger a reaction storm from Host Studio or click 👏 as an attendee. | Floating emojis animate upward smoothly across all connected screens and clean up from DOM after 2.5s. |
| **TC-07** | **Pinned Banner** | Live CTA offer push | Publish a pinned banner from Host Studio with a URL. | Floating offer card appears at bottom-left of video stage for all users; clicking dismiss hides it locally. |
| **TC-08** | **Mobile UX** | Pull-to-refresh lock & Bottom Sheet | Open `/meet/demo` on mobile, swipe down on stage, then tap Chat icon. | Page does not reload on swipe-down; Chat opens as a smooth `75dvh` slide-up Bottom Sheet over the video. |
| **TC-09** | **Wake Lock** | Screen stays awake | Leave `/meet/demo` open on a mobile device for 2+ minutes without touching the screen. | Device screen remains awake and does not auto-dim or lock. |
| **TC-10** | **PWA / APK** | Installability & Deep Link | Visit `/meet/demo` on Android Chrome and tap "Install App", then tap a shared link. | App installs cleanly with standalone dark UI (no URL bar) and opens directly into the meeting lobby. |