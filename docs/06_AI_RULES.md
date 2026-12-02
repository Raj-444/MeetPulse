# AI Coding Rules & Guardrails (MeetPulse)

Follow these strict engineering rules during all code generation and refactoring:

1. **No Hardcoded Fake Numbers in UI:** Never hardcode viewer counts (e.g., `312`) directly in JSX. Always compute via `useSyncedViewers` using `rooms.base_offset` + Supabase Presence + deterministic 10-second time variance.
2. **Strict Mobile Viewport Locking:** Always use `h-[100dvh]` instead of `h-screen` for the conference room layout to prevent mobile browser address bars from hiding the Bottom Control Dock.
3. **Responsive Drawer Pattern:** On viewports `< 1024px`, Chat and Participants MUST render as slide-up Bottom Sheets (`fixed inset-x-0 bottom-0 h-[75dvh] rounded-t-2xl`), never as side-by-side columns.
4. **Zero Third-Party Branding Leaks:** Disable right-click context menus on video containers and never render raw unstyled YouTube overlays or watermarks.
5. **Realtime & Resource Cleanup:** Always unsubscribe from Supabase Realtime channels, destroy `hls.js` instances, and release Screen Wake Locks inside `useEffect` cleanup functions.
6. **Strict TypeScript:** Never use `any` for Supabase rows. Import `Room`, `Participant`, and `Message` interfaces from `src/types/database.ts`.
7. **Performance for 300+ Participants:** Paginate or slice the virtual participant list (e.g., render 30 at a time with a "Load more" or scroll loader) so mobile WebViews remain at 60 FPS.