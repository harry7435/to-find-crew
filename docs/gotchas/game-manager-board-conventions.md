# Game Manager Board Shared-State & Styling Conventions

- **Controlled-prop lifting for cross-component shared UI state.** When a piece of UI state needs to
  be visible/actionable from two separate DOM locations owned by *different* components — e.g. a
  parent's desktop header action-button group and a child's own mobile-only button row — keep it as a
  controlled prop pair on the child (`value` + `onValueChange`), with the actual `useState` living in
  the parent, rather than as child-local state. This is a repeated pattern, not a one-off:
  `selectedPlayers`, `isEditingSelection` (named `isEditingCustomPick` in
  `OrganizerBoard.tsx`/`game-manager/page.tsx`), and `includePlaying` all follow it — the state lives in
  `useTeamPickSelection` (called by the parent). The action row (슬롯 "선수 1"–"선수 4", 랜덤으로 채우기·추천으로 채우기·다시 뽑기, 대기열에 넣기,
  선수 바꾸기, 비우기) is one component, `PickSlotBar`, rendered only by `CustomTeamPicker`: `variant="mobile"` is fixed above
  the tab bar, `variant="desktop"` sits at the top of the picker panel (a `sticky bottom-0` bar at the end was below the fold
  on short screens, where the board-fit lock is off and the page scrolls). The parents' headers no longer carry pick buttons. `includePlaying` was lifted because
  the random fill needs the same candidate set the list shows (`getPickCandidates`).
- **Team pick = one selection, random only fills it.** The 팀 뽑기 tab opens straight on the
  `CustomTeamPicker` list. Checked players (plus eligible pool-`pinned` players) are must-include;
  랜덤으로 채우기 fills the remaining slots via `fillRandomTeam` (pure random, on purpose), and
  추천으로 채우기 via `fillRecommendedTeam` (longest-waiting first, then fewest shared games / no
  직전 게임 pair, from `buildPairHistory`). A fill result is just a full
  `selectedPlayers`; `randomFixedIds` remembers who was fixed so 다시 뽑기 rerolls only the other
  slots, and `pickMode` says which button shows 다시 뽑기. Any change to *who* is selected clears both
  (a TeamCourtBox position swap does not).
- **Pair history (`src/utils/pairHistory.ts`) = completed games + games on court, each counted once.**
  The trial's `useGameManager` writes the `games` record at court assignment, while the realtime
  board's `games` holds completed games only, so `buildPairHistory` skips a court whose `gameId` is
  already in `games`. Queued games are left out (queued players are never pick candidates). An
  effect in the hook drops selected players who stop being candidates, so callers only need
  `dropPlayers`/`reset` for immediate feedback, not for correctness.
  Don't "simplify" these back to local `useState` in the child without checking whether a parent call
  site depends on the same value.
- **`boundedOnDesktop` (`CustomTeamPicker.tsx`) is a related but distinct convention — layout-budget
  delegation, not shared state.** It tells the child whether an ancestor (`OrganizerBoard`'s
  fixed-viewport dashboard — fixed only at `board-fit:` (`md` + tall screen), so the bounded-mode
  `max-h-none` override is `board-fit:max-h-none` and the `max-h-[55vh]` cap still applies when the
  page is unlocked) has already given its tab a fixed height to fill and scroll within
  (`true`), vs. the child sitting on an ordinary unbounded page like `/game-manager` and needing to
  self-limit its own scroll height via `max-h-[55vh]` (`false`, the default). Any new board
  sub-component embedded in both the fixed-viewport `OrganizerBoard` dashboard and a normal-scrolling
  page should follow this same boolean-prop pattern rather than hardcoding one layout assumption.
- **`TeamCourtBox` (`src/components/game-manager/TeamCourtBox.tsx`) deliberately splits color across
  two independent channels — do not merge them.** Player name text + gender icon color always encodes
  *gender* (`getGenderColor()`: `text-blue-600` = male, `text-pink-600` = female), never team side.
  Team side (A = left / B = right) is encoded only via background wash (`bg-blue-50` vs `bg-violet-50`
  on the side container) and border color (`border-blue-200` vs `border-violet-200` on each chip),
  never via text color. All consumers (`CourtManager`, `GameQueue`, `GameHistory`,
  `CustomTeamPicker`, `SpectatorBoard`) render through this single component, so changing its color
  logic changes all of them at once — check both channels stay independent before "simplifying."
- **`waiting_since`/`waitingSince` must not be touched by the queue round-trip — neither
  `enqueueGame` nor `removeFromQueue`.** It tracks "since when has this player been waiting to
  play," and `PlayerList.tsx`'s wait-time badge (`formatElapsed(player.waitingSince, now)`) is shown
  for **both** `status === 'active'` and `status === 'queued'` players, not just `'active'`. This is
  deliberately distinct from a queue party's own `queuedAt`/`board_games.queued_at` (used only by
  `GameQueue.tsx` to show how long the *group* has been queued).
  **The governing rule: only actually playing a game starts a new wait.** So `endCourtGame` resets
  `waiting_since` to `nowIso`, and `useGameManager.ts`'s `cancelCourtGame` restores the pre-game
  value it stashed in `court.prevWaiting`. Entering *and leaving* the queue is a mere continuation of
  an existing wait — a player who was queued and then had the queue entry cancelled never played, so
  their accumulated wait must survive intact.
  Both hooks have hit this twice: first `enqueueGame` nulled `waiting_since`/`waitingSince` on
  entering the queue (the badge vanished the moment a group got matched), then `removeFromQueue` set
  it to `nowIso` on cancelling (the badge restarted from 0). Both are fixed by omitting the field
  from the update entirely. Both failures are silent — the column is nullable and no error is thrown,
  so verify by watching an actual badge across a queue → cancel round-trip, not by checking that the
  write succeeded. If you touch either hook's `enqueueGame`/`removeFromQueue` again, keep this
  invariant in both files — they're an intentionally duplicated pair (see the Spectator Board
  Read-Only Duplication Pattern doc), so a fix in one without the other silently half-fixes the bug.
- **`waiting_since` is no longer cleared when a game starts (`assignQueueToCourt`), and the snapshot hides it
  while the player is `playing`.** This is what makes "대기열로 되돌리기" (`returnCourtGameToQueue`, the court
  ⋯ menu) possible without a schema change: the original wait must survive the assignment so the game can go
  back to the queue "as if never assigned". `buildSnapshot` (`boardSnapshot.ts`, shared by both hooks and the
  spectator board) sets `waitingSince: null` for any player whose *derived* status is `playing`, so wait
  badges, sorting, `getLongestRestSince` and the spectator board behave exactly as when the column was nulled.
  **Never read the raw `board_player_state.waiting_since` for a playing player in new code** — use the snapshot
  value. `endCourtGame` still writes `now` (only actually playing starts a new wait) and `cancelCourtGame` is
  unchanged. The return writes players first (`queued`, `waiting_since` untouched) and the `board_games` row last
  (`status 'queued'`, `court_id`/`started_at` null, guarded by `.eq('status','playing')`; `queued_at` is kept, so
  the game returns to its original queue spot). Games that were already playing at deploy time have a null
  `waiting_since`; on return those players get `now`. A player who is playing *and* in another queued game
  ("다음 대기") blocks the return (it would put them in two queued games). `useGameManager` restores from
  `court.prevWaiting` instead and puts the item at the front of the queue (the local queue keeps no original
  position).
- **Known divergence, not yet fixed: `cancelCourtGame` in `useBoardRealtime.ts` still resets
  `waiting_since` to `nowIso`**, while `useGameManager.ts`'s equivalent restores `court.prevWaiting`.
  Cancelling a game means the game didn't happen, so by the rule above the server-backed board is
  wrong here. It isn't a simple fix: the localStorage board keeps `prevWaiting` on the in-memory
  court object, and there is no column on `courts`/`board_games` to stash it — closing the gap needs
  a schema decision (additive-only convention applies). Don't "align" the two by copying the
  `nowIso` behaviour into `useGameManager.ts`.
- **Player status priority is `playing` > `queued` > `active`, and "게임중 + 다음 대기" is stored as
  `playing`.** An organizer can queue a currently-playing player into ONE upcoming game (invariant:
  at most 1 court + 1 queued game per player — keeps status derivation a simple priority and the
  demand is rare). The "다음 대기" badge/notice is derived by looking the player up in the queued
  games, not from a status value. So `endCourtGame`/`cancelCourtGame`/`removeFromQueue`/`enqueueGame`
  must **not** blindly overwrite with `active`/`queued`: each looks at the player's *other* game
  (`endCourtGame`: queued elsewhere → `queued`, else `active`; `enqueueGame` leaves `playing` players
  as `playing`). Simplifying to an unconditional write puts a player on two courts or loses their
  queued slot, with no error. `useBoardRealtime` reads the other games from the DB right before
  writing (`fetchBusyPlayers`, not the local snapshot, so another organizer's change is seen);
  `useGameManager` derives it from in-memory state. The two are an intentional pair — change both.
  **Display status is derived from `board_games`, not read from storage.** `buildSnapshot` (shared by
  both hooks) sets `playing`/`queued` from the player's games and demotes a stored `playing`/`queued`
  that no game backs to `active`. So status-level races (a player stuck `queued` with no queued game,
  or `active` while in a queued game) self-heal on the next snapshot; stored `player_status`
  playing/queued is just a write-side hint. **Don't read stored `player_status` for playing/queued
  decisions anywhere new — derive from `board_games`** (see the leave route).
  **Accepted race (no DB function yet):** two organizers simultaneously queuing the same playing player
  into different queued games can break the 1+1 invariant, and assigning both at once could bypass the
  court-assignment guard. The real fix is a Postgres function taking a per-session advisory lock for
  enqueue/assign — deferred, needs DB sign-off.
- **`useBoardRealtime.ts`'s multi-step writes are ordered so a mid-sequence failure is recoverable by
  pressing the same button again — don't reorder them.** Each board action touches one `board_games`
  row plus up to four `board_player_state` rows as separate requests (no transaction), so a network
  drop between them leaves a half-applied state. The rule: never write the step that *removes the
  retry handle* first. `endCourtGame`/`cancelCourtGame` look the game up by `court_id` +
  `status = 'playing'`, and `removeFromQueue` by the queue row's id — so those three reset the
  players **first** and complete/delete the game row **last**. In the opposite order a failure
  leaves players stuck in `playing`/`queued` with no game row left to act on, and nothing in the UI
  can release them (`handleToggleAttending` refuses `playing`/`queued` players). `enqueueGame`
  inserts the game first and, if the player updates fail, deletes the row it just inserted so a
  retry can't queue the same four twice. `assignQueueToCourt` keeps game-first order because its
  half-applied state (game on court, players still `queued`) is released by ending/cancelling that
  court. A real fix is a DB function per action; until then the ordering is the safety mechanism.
- **Every `useBoardRealtime` action returns `Promise<boolean>` and shows its own error toast;
  `OrganizerBoard` handlers must `await` it and show the success toast only on `true`.** The
  handlers used to fire `toast.success` synchronously right after calling the action (a pattern
  inherited from the synchronous localStorage hook `useGameManager`), so a failed write still
  announced success. `loadSnapshot` in both board hooks likewise bails out without touching state
  when any of its reads fails — treating a failed read as `[]` blanked the board on a brief network
  drop. Simulate with DevTools → Network → Offline; a single-tab happy-path check proves nothing here.
- **The organizer's "현황판 보기" toggle (`isViewOnly` in `src/app/badminton/[id]/page.tsx`) swaps
  `OrganizerBoard` for `SpectatorBoard`, which unmounts the organizer board — every piece of its local
  `useState` is lost on each toggle.** That is more than the players picked in `CustomTeamPicker`
  before confirming: the left tab, attendance filter, expanded-queue state and open modals reset too.
  Accepted trade-off, not a bug; server-backed state (courts, queue, games) is untouched. The toggle
  itself is page-level `useState`, so a refresh returns to the management view. Don't "fix" it by
  persisting or hiding-instead-of-unmounting unless the user asks — hiding would keep
  `useBoardRealtime`'s subscription alive alongside the spectator's. The read-only guarantee of the
  view-only mode is covered in `spectator-board-duplication.md`.
- **Queue order: `board_games.queued_at` is a pure sort key, and the queue badge uses members' `waitingSince`.**
  `buildSnapshot` sorts the queue by `queued_at` ascending (tiebreak `id`) because neither hook's
  `board_games` fetch has an ORDER. `useBoardRealtime.moveQueueItem(id, 'up' | 'down')` reorders by
  rewriting `queued_at` of **only the moved row** to the midpoint between its two new neighbours
  (top: neighbour − 60 s; bottom: midpoint of the last item and now, never in the future so newly
  enqueued games still land after it). It is a single-row UPDATE on purpose: it is atomic, whereas a
  two-row swap that fails halfway leaves two rows with the same `queued_at` (an ambiguous order).
  If the midpoint can't land strictly between the bounds at ms precision, it fails with a retry
  message and no `cause` (not a bug worth reporting). 0 updated rows = "이미 처리된 대기열입니다"
  without `cause` too (normal concurrency). `useGameManager.moveQueueItem` just swaps array
  positions; its `queuedAt` is not used for ordering. Since `queued_at` no longer means "when it was
  queued", the queue card's wait badge doesn't use it: `GameQueue`/`SpectatorBoard` show
  `최장 {elapsed}` from the earliest `waitingSince` among members who aren't `playing`
  (`getLongestRestSince` in `src/utils/queueWait.ts`), hidden when no member qualifies.
- **Queue item "선수 바꾸기" (`updateQueueItemPlayers`) edits a queued game in place; `queued_at` is untouched so it keeps its spot.**
  `useBoardRealtime` order: busy check (`fetchBusyPlayers(..., queueItemId)` excludes this item; another queued game's
  player → reject) → read current `player_ids` → UPDATE the row **first** (`.eq('status','queued').select('id')`, 0 rows =
  "이미 처리된 대기열입니다", no `cause`) → added players `queued`+`pinned:false` (playing ones: `pinned:false` only) →
  removed non-playing players `active`. `waiting_since` is never written (same rule as enqueue/remove). Row first is safe
  because `buildSnapshot` derives playing/queued from `board_games`; `fetchBusyPlayers` reads `board_games` too, so a failed state
  write is only reported (inside `updatePlayerStates`) and the edit still returns success, with no rollback of the row. `useGameManager` mirrors it on local state — change both.
  **While editing (`editingQueueItemId` in `OrganizerBoard`/`game-manager/page.tsx`), the picker gets `pickQueuedPlayerIds`
  (queue minus the edited item) and `pickPlayers` (that item's `queued` players shown as `active`) — `getPickCandidates`
  only accepts `active`, so without the status mapping the item's own players could not be re-picked.** `PlayerList` keeps
  the real `queuedPlayerIds`/`players`. The parent captures `baseIds` (the item's `playerIds`) and the previous `includePlaying`
  at edit entry (`editSessionRef`); `updateQueueItemPlayers(id, ids, baseIds)` rejects when the row's current `player_ids`
  differ from `baseIds` (order-sensitive, compared in JS — not PostgREST `.eq` on the array; "다른 운영진이 먼저…", no `cause`),
  and the trial hook mirrors it. Every way edit mode ends (cancel, success, own assign/cancel, vanish) goes through `endEdit()`,
  which restores `includePlaying` (entry auto-enables it when a member is `playing`). If the edited item vanishes from
  `queue`, the effect ends edit mode **and clears the selection** (those picked objects are `active`-mapped copies, stale as a
  normal pick) with one toast — suppressed when this client caused it (`selfHandledItemRef`: own confirm/assign/cancel, e.g.
  confirm failing with "이미 처리된 대기열입니다" already toasted). The ref is cleared by `endEdit`, not in `finally`, because
  the snapshot render and the post-`await` code have no fixed order. Entry is ignored while `isSubmittingGame`.

## 모바일(<md) 전용 트리와 되돌리기

- `PlayerList`, `CustomTeamPicker`, `GameQueue`, `CourtManager`는 `useIsMobile()`(`(width < 48rem)`, Tailwind `max-md`와 같은 경계)로 모바일 전용 트리를 따로 그린다. 서버 스냅샷은 `false`라 데스크톱 동작은 그대로이고, 모바일에서만 hydration 직후 한 번 바뀐다. 그래서 `if (isMobile) return …` 뒤에 훅을 두면 안 된다.
- 모바일 인원 행은 탭해도 아무 일 없고(스크롤 중 오탭 방지), 수정은 연필 버튼, 일괄 변경은 `선택` 모드에서만 한다.
- 휴식·참석 해제는 확인창 대신 실행 후 되돌리기 토스트를 띄운다(`src/utils/bulkUndo.ts`). 되돌릴 값은 쓰기 전에 복사해 두고, 되돌리는 시점에 그 선수가 아직 "방금 바꾼 상태"일 때만 복원한다. `/game-manager`는 status를 직접 저장하므로, 이 검사를 빼면 그사이 대기열에 들어간 선수가 쉬는 중으로 돌아가 두 게임에 들어갈 수 있다.
- 코트 삭제는 확인창을 기다리는 동안 배정이 끼어들 수 있어서, 확인 뒤 최신 courts(ref)로 다시 보고, 보드에서는 `removeCourt`가 DB의 `playing` 게임까지 확인한다(`board_games.court_id`는 ON DELETE SET NULL이라 지워지면 게임이 코트 없이 남는다).
