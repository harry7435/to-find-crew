# Auth Profile Source of Truth and Email Onboarding

- **Display name and photo come from the `users` table, not from OAuth `user_metadata`.**
  `AuthContext` (`src/contexts/AuthContext.tsx`) exposes `profile` (`users.name` / `profile_image`)
  and `refreshProfile()`. `Header.tsx` prefers `profile`. For the name it falls back to the Kakao/Google
  `user_metadata` until `profile` loads. For the photo it doesn't: the Kakao picture is refreshed
  on every login, while `users.profile_image` keeps the sign-up value, so falling back made the header
  flash the newer picture and then switch to the older one. While `profile` (`AuthContext.profileLoading`) or the image
  itself is loading, the avatar shows a skeleton; initials appear only when there is no photo or it
  fails to load. After any code path edits those columns, call
  `refreshProfile()` or the header stays stale. The token's `user_metadata` is a snapshot from login
  time and never reflects a profile edit.
- **`/auth/callback` must only create the `users` row, never overwrite it.** It upserts with
  `{ onConflict: 'id', ignoreDuplicates: true }`. It used to overwrite `name`/`profile_image` with
  the social values on every login, which silently reset whatever the user had set on `/profile`.
  Don't turn it back into a plain upsert, and don't add "refresh from social" there.
- **Email onboarding state lives in Supabase auth `user_metadata`** under
  `name_confirmed`, `password_set` and `password_prompt_skipped` — chosen so no schema change was
  needed. A signed-in user can edit their own `user_metadata`, so these flags drive **what the UI
  shows only**; never use them for authorization. `AuthContext.emailOnboarding`
  (`isPending`, `needsName`, `needsPassword`, `dismiss`) is the single place that decides it. It
  checks `app_metadata.provider === 'email'` first, because a Kakao user has none of the three keys
  and would otherwise look like someone who still needs onboarding. "나중에" is remembered per user id
  in `sessionStorage` (`email_onboarding_dismissed`), so it returns in a new browser session.
- **Modal ordering: onboarding goes first.** `EmailOnboardingModal` is mounted once in `AppShell`.
  Any modal that can open on page load or right after login must stay closed while
  `emailOnboarding.isPending` is true, or two Radix dialogs stack and nothing errors. The two that
  do this today: `UserInfoModal` in `src/app/badminton/[id]/page.tsx` and `MigrateModal` in
  `src/app/game-manager/page.tsx`. Gate the `isOpen` prop only — don't touch the migration flag
  handling next to it (`docs/gotchas/game-manager-login-migration.md`). `isPending` is already
  `false` while `loading` is true, so this does not reintroduce the `useAuth()` loading race
  described in `CLAUDE.md`. The modal never mounts on `/auth/login`, `/auth/callback` or
  `/random-picker`, because `AppShell` returns early for `NO_GLOBAL_HEADER_ROUTES`.
- **Email signup / password reset use a one-time code, not a link, and everything happens inside
  `/auth/login`.** Steps: email → `signInWithOtp` (`sendEmailCode`; `shouldCreateUser: true` for
  signup, `false` for reset) → code → `verifyOtp` type `email` (`verifyEmailCode`, which logs the user
  in) → password form → `updateUser({ password, data })` → `router.replace('/auth/callback')`. Signup's
  `data` is `{ name, name_confirmed: true, password_set: true }` so `EmailOnboardingModal` stays closed;
  reset sends only `password_set`. **The `updateUser` must finish before the redirect:** the callback
  creates the `users` row from the session's `user_metadata.name`, and `updateUser` refreshes that
  stored session, so a real name lands in the row (the callback never overwrites an existing row, so a
  too-early redirect would fix the temp name in place). A signup code for an account that already
  finished signup (non-email provider or `password_set === true`) skips the password form and goes
  straight to the callback, otherwise the form would overwrite a real user's name and password. A signup
  abandoned after the code step (tab closed, browser back) leaves a logged-in user with no password,
  no name and **no `users` row**, because the callback never ran. The onboarding modal then opens but
  its name save fails with "로그아웃 후 다시 로그인해주세요". Recovery is to run signup again with the
  same email: the account has no `password_set`, so it reaches the password form. The page hides
  "홈으로 돌아가기" during the password step to make this less likely. It is not prevented. Reset for an unknown email fails with
  `otp_disabled`/`signup_disabled`, shown as "가입되지 않은 이메일입니다".
- **Password sign-in also goes through `/auth/callback`** (`signInWithPassword`, then
  `router.replace('/auth/callback')`), so first-login row creation and the game-manager migration
  redirect stay in one place. `sendEmailCode` still passes `emailRedirectTo: /auth/callback` as a
  safety net. If a mail still contains a link and the user clicks it instead of typing the code, the
  callback creates the `users` row with a temporary name and the onboarding modal collects the name
  and password. Without it Supabase sends the user to the Site URL, and the callback never runs. So
  the Auth Redirect URLs allow-list problem in `CLAUDE.md` still applies to email as well as Kakao.
  Clicking the link also consumes the token, so typing the code afterwards fails as expired.
- **Supabase dashboard settings this depends on** (no code error if they drift): email/password
  sign-in enabled; **both email templates, "Magic Link" and "Confirm signup" (a new user of
  `signInWithOtp` may get the signup one), must contain `{{ .Token }}` and should drop `{{ .ConfirmationURL }}`** —
  with only the link, users get a mail with no code and the code step can't be completed, and a link
  left next to the code invites the click described above; OTP length (the input accepts
  6–10 digits) and expiry are dashboard settings too; Minimum password length equal to `MIN_PASSWORD_LENGTH` in
  `src/utils/password.ts` (6); "Secure password change" on, which makes a password change from an
  old session fail with `reauthentication_needed` (mapped to a "log in again" message in
  `describePasswordError`; signup/reset are unaffected since `verifyOtp` just made a fresh session). Change the dashboard value and the constant together.
- **Known gaps, not verified or not fixed:** an account that signed up with Kakao and later used an
  email code with the same address may keep `provider === 'kakao'`, so it would get no password card
  (unchecked). Accounts created by the old magic-link flow have no password until they use
  "비밀번호 찾기", the onboarding modal or `PasswordSection` on `/profile`. A second device can ask for a password again until its session refreshes. Changing a
  password does not ask for the current one. Account deletion is out of scope. Design and plan:
  `docs/superpowers/specs/2026-08-13-email-auth-onboarding-design.md` and
  `docs/superpowers/plans/2026-10-08-email-auth-onboarding.md` (local-only, gitignored).
