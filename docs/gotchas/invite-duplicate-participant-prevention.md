# Invite Flow: Guest/Login Duplicate-Participant Prevention

- When an organizer pre-registers players as guests (`guest_participants` — no `user_id`/`phone`
  column, per the additive-only schema convention in `CLAUDE.md`) and the real person later joins
  the same session by logging in via the invite link, there is no reliable way to detect "this
  logged-in user is the same person as that guest row" — `guest_participants` has no field linking
  it to a `users` row, and matching by name alone is unsafe (typos, duplicate names, nicknames the
  organizer typed in).
- Rather than adding a schema column to support auto-matching, or a name-matching heuristic,
  `InvitePage` (`src/app/badminton/invite/[code]/page.tsx`) asks a logged-in user to explicitly
  choose between **"참가자로 추가하고 입장"** (calls `/api/badminton/sessions/join`, adds a
  `session_participants` row) and **"인원 추가 없이 보기만 하기"** (skip joining, navigate straight
  to `/badminton/[id]` — no participant row needed, since viewing only requires `isOrganizer` to
  evaluate `false` and fall through to `SpectatorBoard`) when they land on an invite link.
- **Do not "fix" this by adding automatic name-matching** between `session_participants`/`users` and
  `guest_participants`, or by adding a linking column to `guest_participants`, without checking with
  the user first — both were considered and explicitly rejected this way: the name typed for a guest
  entry might not match the logged-in account's display name at all, so any automatic matcher risks
  merging the wrong two people (or failing to merge the same person) with no visible error. If an
  organizer needs to clean up a stale duplicate guest entry, that's a manual removal from the board,
  not something this flow should try to detect automatically.

## 연결 요청(participant_link_requests)으로 합치기

- 위의 "수동 선택" 원칙을 그대로 두고, 같은 사람이 게스트와 로그인 참가자로 둘이 된 경우를 **요청 → 운영진 승인**으로
  정리하는 흐름이 추가됐다. 합치기는 항상 운영진 승인이 필요하다.
- 참가자 쪽: 초대 페이지(`InvitePage`)의 로그인 참가가 성공했을 때, 세션에 게스트가 1명 이상이고 내 대기 요청이 없고
  이 브라우저에서 이 세션에 아직 답하지 않았으면(`src/utils/linkStepAnswered.ts`, localStorage) `LinkGuestStep`이 **명단 전체**를 라디오로 보여준다. 계정 이름은 별명인 경우가 많아 이름 일치로 후보를
  거르면 정작 본인을 못 찾기 때문이다. `AuthContext.profile.name`과 같은 이름(공백 전부 제거 + 대소문자 무시,
  `normalizeName`)은 **맨 위로 정렬만** 하고 미리 선택하지 않는다. **이름 일치는 정렬 힌트일 뿐이고, 합치기는 항상 운영진
  승인이 필요하다. 이름으로 자동 합치기는 여전히 거부된 방식이다.** "명단에 없어요"로 건너뛸 수 있고, 요청이 실패해도 참가는
  이미 끝났으니 에러만 보여주고 입장은 계속할 수 있다. `JoinSessionForm`(접근 코드 입력)은 초대 페이지로 넘길 뿐 참가
  호출을 하지 않으므로 같은 단계를 거친다.
- 표시 조건에 `already_joined`를 쓰지 않는다. 참가 API는 단계가 뜨기 전에 이미 참가를 끝내므로, 명단 화면에서 새로고침하고
  다시 누르면 `already_joined`가 와서 영영 다시 묻지 않게 된다(실제로 겪음). 그래서 "답했는지"를 따로 기록한다. 요청을
  보냈거나 "명단에 없어요"를 누르면 답한 것으로 치고, 요청이 실패한 채 건너뛰면 기록하지 않아 다음에 다시 묻는다.
- API: `src/app/api/badminton/sessions/link-requests/` (`POST` 생성, `[requestId]` `DELETE` 거절/취소,
  `[requestId]/approve` `POST` 승인). 사용자 본인의 Supabase 세션으로 동작하므로 권한은 RLS(INSERT: 내 참가자 행 + 같은 세션의
  게스트, DELETE: 운영진 또는 요청자)와 `approve_participant_link_request()`의 `is_session_organizer` 확인이 맡는다.
  UPDATE 정책이 없어서 생성 라우트는 내 기존 요청을 지우고 다시 넣는다(참가자당 대기 요청 1개).
- `approve_participant_link_request()`(SECURITY DEFINER)가 한 트랜잭션으로 합친다. 같은 게임에 두 id가 함께 있으면
  `both_in_same_game`(409). 아니면 이 세션의 모든 `board_games.player_ids`에서 게스트 id를 참가자 id로 치환하고(지난 기록 포함),
  게스트 표시 정보는 `session_participant_overrides`의 **비어 있는 필드에만** 채우며(운영진이 이미 고친 값은 유지),
  게스트의 `board_player_state` 값을 참가자 행으로 옮기고, 게스트 row를 지운다(요청은 cascade). `player_ids`는 FK 없는
  uuid[]라서 이 치환을 빼먹으면 게임 기록에 "알 수 없음"이 남는다. 예외 메시지(`not_organizer` 등)를 승인 라우트가 403/409로 옮긴다.
- 운영진 화면은 `useLinkRequests`(읽기 + API 호출)로 분리했다. 쓰기가 있는 훅을 스펙테이터 훅과 섞지 않는다.
  승인 후 보드 갱신은 `useBoardRealtime`의 기존 구독(게스트 삭제, override, 상태, 게임)이 맡는다.
