# Session Access Code (`badminton_sessions.access_code`)

- **The access code is an invite secret.** Anyone who has it can join a session through
  `/badminton/join` → `/badminton/invite/[code]`, so only organizers (creator or `session_organizers`)
  should see it. The organizer-only UI hides the code, QR and share buttons, and the share button
  sends the spectator link (`/badminton/[id]`) only — never the code (PR #12).
- **API routes strip it for non-organizers (PR #13).** `GET /api/badminton/sessions/[id]` keeps it
  only for organizers (decided from the `session_organizers` rows fetched in the same query),
  `GET /api/badminton/sessions` (no auth, every session) always drops it, and `my-sessions` keeps it
  only for sessions where the caller is creator/organizer. Session creation (`POST`) returns it to
  the creator on purpose. The join/leave routes return hand-picked fields, not the row. **Any new
  route that returns `badminton_sessions` rows (`select('*')` included) must strip it the same way.**
- **This is UI/API hygiene, not a security boundary — yet.** `supabase-schema.sql` has
  `"Anyone can read badminton sessions" ... FOR SELECT USING (true)`, and the anon key ships to the
  browser, so `access_code` is still directly readable through PostgREST. Closing that needs a
  column-level restriction like `users` (see [users-table-column-grants.md](users-table-column-grants.md))
  and moving the invite page's client-side `.eq('access_code', …)` lookup to a server route or RPC
  first, or the invite page breaks. That is a privilege change on an existing table: query
  `pg_policies` / `role_table_grants` on the live DB first and get explicit sign-off (CLAUDE.md).
