# Guest Favorites (`/badminton/favorites`) — localStorage-only by design

- **UI name ≠ code name.** Users see this as **'최근 본 모임'** (renamed from '즐겨찾기' on 2026-12-09)
  because entries are added automatically, never by a user-pressed star — '즐겨찾기' read as "sessions
  I starred". The route `/badminton/favorites`, the `guestFavorites.ts` helpers and the
  `guest_favorite_sessions` key keep the old name on purpose: renaming them would break shared/
  bookmarked links and orphan every browser's existing list. '내 모임' is account-based
  (created / organizer / logged-in participant); '최근 본 모임' is device-based (guest-joined or
  spectated). Guest-joined sessions never appear in '내 모임' because `guest_participants` has no
  link to a user account.

- `src/utils/guestFavorites.ts` stores favorited session IDs in a single `localStorage` key
  (`guest_favorite_sessions`) in the browser, with no server-side table or sync — this is
  intentional, not a stopgap. It's the only session-recovery mechanism available to a *guest*
  (non-logged-in) participant: guests have no account, so `my-sessions`
  (`/api/badminton/sessions/my-sessions`) can't help them find their way back to a session.
  `addFavoriteSessionId()` has two callers: right after a successful guest join
  (`InvitePage.handleGuestJoin` in `src/app/badminton/invite/[code]/page.tsx`), and in
  `src/app/badminton/[id]/page.tsx` for spectators of a non-completed session — logged-out
  visitors, and logged-in users who are not the creator/organizer/participant (gated on
  `authLoading` being false, so the role check never runs with a not-yet-loaded `user`).
  Removal is only the X button on `/badminton/favorites`; revisiting a session re-adds it, which
  is accepted. The home page (`src/components/home/MySessionsEntry.tsx`) shows up to 3 active
  favorites to everyone — logged-in users see them as a second list under '내 모임', minus
  sessions already in my-sessions. Showing only my-sessions after login made a session spectated
  while logged out vanish from home (2026-12-09).
- Known/accepted downside: favorites don't follow the guest across devices/browsers, and clearing
  site data loses them — the only recovery path then is re-requesting the invite link from the
  organizer. This was judged acceptable because the invite link is always the pre-existing fallback
  anyway; this feature only adds a shortcut, it doesn't replace anything.
- **Don't "upgrade" this to a server-backed table without checking with the user first** — doing so
  would require a way to identify a guest without login (e.g. a persisted device ID), which is a
  bigger design question than this feature was meant to solve.
- **Not the same list as `session_last_viewed`.** `src/utils/sessionViews.ts` keeps a separate
  localStorage map (session id → last time `/badminton/[id]` was opened on this device, every role,
  capped at 200) used only to sort '내 모임' (home and `/badminton/my-sessions`) by recent view;
  never-viewed sessions follow by `session_date`. It doesn't add or remove anything from '최근 본
  모임', which still sorts by `session_date`.
