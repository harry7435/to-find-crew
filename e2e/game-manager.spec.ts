import { test, expect, type Page, type TestInfo } from '@playwright/test';
import {
  registerPlayers,
  addCourt,
  noHorizontalScroll,
  gotoTab,
  tabOf,
  isMobile,
  randomButton,
  attendancePickerButton,
  showView,
  pickerScope,
  pickCountText,
  setIncludePlaying,
  queueItems,
  cancelFirstQueueItem,
  noAssignableText,
} from './helpers';

/** 인원 풀 카드. 데스크톱엔 팀 뽑기 영역에도 같은 이름 요소가 있어 풀 안으로 한정한다. */
const pool = (page: Page) => page.locator('[data-slot="card"]').filter({ hasText: '인원 풀' });
/** 선택한 선수 일괄 변경 바. */
const bulkBar = (page: Page) => page.getByRole('region', { name: '선택한 선수 일괄 변경' });

test.beforeEach(async ({ page }, testInfo) => {
  await page.goto('/game-manager');
  if (testInfo.project.name === 'mobile') {
    // dev 서버의 Next 인디케이터(좌하단)가 가장 왼쪽 탭 위에 떠서 클릭을 가로챈다. 프로덕션엔 없다.
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  }
});

test('빈 목록에서 [선수 등록]으로 등록 모달이 열린다', async ({ page }) => {
  const hint = page.getByText("'선수 등록' 버튼으로 오늘 온 사람을 추가하세요");
  await expect(hint).toBeVisible();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  // 안내 문구와 같은 빈 상태 블록 안의 버튼
  await hint.locator('..').getByRole('button', { name: '선수 등록' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('선수 등록', { exact: true }).first()).toBeVisible();
  await expect(dialog.locator('#player-name')).toBeVisible();
});

test('여러 명을 목록에 모은 뒤 빼고 한 번에 등록한다', async ({ page }) => {
  const hint = page.getByText("'선수 등록' 버튼으로 오늘 온 사람을 추가하세요");
  await page.getByRole('button', { name: '선수 등록' }).filter({ visible: true }).first().click();
  const dialog = page.getByRole('dialog');
  for (const name of ['가', '나', '다']) {
    await dialog.locator('#player-name').fill(name);
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
  }
  // 전제: 아직 아무도 등록되지 않았다(빈 인원 풀 안내가 그대로 보인다)
  await expect(hint).toBeVisible();
  await expect(dialog.getByText('등록할 선수 3명')).toBeVisible();
  await dialog.getByRole('button', { name: '나 빼기' }).click();
  await expect(dialog.getByText('등록할 선수 2명')).toBeVisible();
  await dialog.getByRole('button', { name: '2명 등록' }).click();
  await expect(page.getByText('2명을 등록했어요')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(pool(page).getByText('가', { exact: true })).toBeVisible();
  await expect(pool(page).getByText('다', { exact: true })).toBeVisible();
  await expect(pool(page).getByText('나', { exact: true })).toHaveCount(0);
});

test('이름만 입력하고 추가하지 않은 선수도 등록 때 함께 들어간다', async ({ page }) => {
  await page.getByRole('button', { name: '선수 등록' }).filter({ visible: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#player-name').fill('가');
  await dialog.getByRole('button', { name: '추가', exact: true }).click();
  await dialog.locator('#player-name').fill('나');
  await expect(dialog.getByText('등록할 선수 1명')).toBeVisible();
  await dialog.getByRole('button', { name: '2명 등록' }).click();
  await expect(page.getByText('2명을 등록했어요')).toBeVisible();
  await expect(pool(page).getByText('가', { exact: true })).toBeVisible();
  await expect(pool(page).getByText('나', { exact: true })).toBeVisible();
});

test('등록한 선수는 바로 참석이고 랜덤 뽑기가 켜진다', async ({ page }, testInfo) => {
  await registerPlayers(page, ['가', '나', '다', '라']);
  if (isMobile(testInfo)) await expect(page.getByRole('heading', { name: '오늘 참석 4명' })).toBeVisible();
  else await expect(page.getByRole('button', { name: '참석 4' })).toBeVisible();
  await gotoTab(page, testInfo, '팀뽑기');
  await expect(randomButton(page, testInfo)).toBeEnabled();
});

test('확정 → 대기열 강조, ▶ 코트 → 코트 강조', async ({ page }, testInfo) => {
  await registerPlayers(page, ['가', '나', '다', '라']);
  await gotoTab(page, testInfo, '코트');
  await addCourt(page);
  await gotoTab(page, testInfo, '팀뽑기');
  await randomButton(page, testInfo).click();
  await page.getByRole('button', { name: '대기열에 넣기' }).click();
  await expect(page.getByText('대기열 1번째로 추가했어요')).toBeVisible();
  await expect(page.getByText('방금 추가 · 1번째')).toBeVisible();

  await page.getByRole('button', { name: /코트 1/ }).click();
  await expect(page.getByText('게임 시작', { exact: true })).toBeVisible();
});

test('카드를 골라 [참석 해제]하면 참석 필터 목록에서 빠진다', async ({ page }, testInfo) => {
  // 카드를 눌러 고르는 건 데스크톱 동작이다. 모바일은 '선택' 모드가 따로 있다(아래 모바일 테스트).
  test.skip(isMobile(testInfo));
  await registerPlayers(page, ['가']);
  const card = pool(page).getByRole('checkbox', { name: '가' });
  const pickers = pool(page).getByRole('button', { name: '참석자 선택' }).filter({ visible: true });
  await expect(card).toHaveAttribute('aria-checked', 'false');
  await expect(bulkBar(page)).toBeHidden();
  // 참석자가 있으면 액션 줄 버튼 하나뿐
  await expect(pickers).toHaveCount(1);
  await card.click();
  await bulkBar(page).getByRole('button', { name: '참석 해제', exact: true }).click();
  // '참석' 필터가 기본이라 미참석이 되면 목록에서 빠지고 가운데 [참석자 선택]만 남는다
  await expect(card).toBeHidden();
  await expect(bulkBar(page)).toBeHidden();
  await expect(pickers).toHaveCount(1);
});

test('참석 0명(참석 필터)이면 [참석자 선택]은 가운데 버튼 하나만, 참석 처리하면 액션 줄로 돌아온다', async ({
  page,
}, testInfo) => {
  test.skip(isMobile(testInfo));
  await registerPlayers(page, ['가']);
  // 데스크톱엔 팀 뽑기 영역에도 같은 이름 버튼이 있어 인원 풀 카드 안으로 한정한다
  const pickers = pool(page).getByRole('button', { name: '참석자 선택' }).filter({ visible: true });
  const addButton = pool(page).getByRole('button', { name: '선수 등록' }).filter({ visible: true });
  const card = pool(page).getByRole('checkbox', { name: '가' });
  await expect(page.getByRole('button', { name: '참석 1' })).toBeVisible();
  await expect(pickers).toHaveCount(1);
  // 전제: 참석 상태일 때 버튼은 선수 등록과 같은 줄(액션 줄)
  const rowPick = await pickers.boundingBox();
  const rowAdd = await addButton.boundingBox();
  expect(Math.abs(rowPick!.y - rowAdd!.y)).toBeLessThan(4);
  await card.click();
  await bulkBar(page).getByRole('button', { name: '참석 해제', exact: true }).click();
  await expect(card).toBeHidden();
  await expect(pickers).toHaveCount(1);
  // 남은 하나는 목록 영역(가운데 빈 상태)에 있어 액션 줄 아래에 있다
  const centerPick = await pickers.boundingBox();
  const addBox = await addButton.boundingBox();
  expect(centerPick!.y).toBeGreaterThan(addBox!.y + addBox!.height);
  // 미참석 선수를 참석 처리하면 액션 줄 버튼이 돌아온다
  await page.getByRole('button', { name: '미참석 1', exact: true }).click();
  await expect(card).toHaveAttribute('aria-checked', 'false');
  await card.click();
  await bulkBar(page).getByRole('button', { name: '참석 처리', exact: true }).click();
  // 미참석 필터에서 참석이 되면 목록에서 빠진다
  await expect(card).toBeHidden();
  await page.getByRole('button', { name: '참석 1', exact: true }).click();
  await expect(card).toBeVisible();
  await expect(pickers).toHaveCount(1);
  const backPick = await pickers.boundingBox();
  const backAdd = await addButton.boundingBox();
  expect(Math.abs(backPick!.y - backAdd!.y)).toBeLessThan(4);
});

test('가로 스크롤 없음', async ({ page }) => {
  await expect(page.getByText("'선수 등록' 버튼으로 오늘 온 사람을 추가하세요")).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await registerPlayers(page, ['가', '나', '다', '라']);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test.describe('모바일 하단 탭', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile');
  });

  test('탭 전환 시 해당 섹션만 보인다', async ({ page }) => {
    await expect(tabOf(page, '인원')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: '랜덤으로 채우기' })).toBeHidden();
    // 선수 0명이면 액션 줄 버튼은 숨고 빈 상태 버튼만 남는다. 다른 곳의 버튼이 새면 2 이상이 된다.
    await expect(page.getByRole('button', { name: '선수 등록' }).filter({ visible: true })).toHaveCount(1);
    await tabOf(page, '팀뽑기').click();
    await expect(page.getByRole('button', { name: '랜덤으로 채우기' })).toBeVisible();
    await expect(page.getByRole('button', { name: '선수 등록' }).filter({ visible: true })).toHaveCount(0);
  });

  test('확정하면 대기 탭, 배정하면 코트 탭으로 자동 전환', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await tabOf(page, '코트').click();
    await addCourt(page);
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(tabOf(page, '대기')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('방금 추가 · 1번째')).toBeVisible();
    await page.getByRole('button', { name: '코트 1', exact: true }).click();
    await expect(tabOf(page, '코트')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('게임 시작', { exact: true })).toBeVisible();
  });

  test('직접 선택 중인 선수가 탭을 오가도 유지된다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await tabOf(page, '팀뽑기').click();
    const rows = page.getByRole('group', { name: '쉬는 선수' }).getByRole('button');
    await rows.nth(0).click();
    await rows.nth(1).click();
    await expect(page.getByText('2/4명 골랐어요')).toBeVisible();
    // 탭 바 배지에도 고른 수가 보인다
    await expect(tabOf(page, '팀뽑기')).toContainText('2/4');
    await tabOf(page, '인원').click();
    await tabOf(page, '팀뽑기').click();
    await expect(page.getByText('2/4명 골랐어요')).toBeVisible();
    // 선택된 행만 aria-pressed
    await expect(rows.and(page.locator('[aria-pressed="true"]'))).toHaveCount(2);
  });

  test('마지막 콘텐츠가 하단 바에 가려지지 않는다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    const overflows = () => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
    for (const name of ['자', '차', '카', '타', '파', '하']) {
      if (await overflows()) break;
      await registerPlayers(page, [name]);
    }
    expect(await overflows()).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bar = await page.getByRole('tablist', { name: '화면 섹션' }).boundingBox();
    // 현재 탭에서 보이는 마지막 섹션 카드(페이지 루트의 마지막 가시 자식)
    const lastCard = await page.evaluate(() => {
      const root = document.querySelector('[class*="max-md:pb-"]');
      const last = Array.from(root?.children ?? [])
        .filter((el) => (el as HTMLElement).offsetHeight > 0 && getComputedStyle(el).position !== 'fixed')
        .pop();
      const r = last?.getBoundingClientRect();
      // 카드 자체의 mb-3 마진은 제외하고, 바 높이 패딩이 만드는 여백만 잰다
      // (마진은 래퍼 밖으로 새어 나오므로 마지막 자식 체인을 따라 합산)
      let margin = 0;
      for (let el: Element | null = last ?? null; el; el = el.lastElementChild)
        margin += parseFloat(getComputedStyle(el).marginBottom) || 0;
      return r ? { y: r.y, height: r.height + margin } : null;
    });
    expect(bar).not.toBeNull();
    expect(lastCard).not.toBeNull();
    expect(bar!.y - (lastCard!.y + lastCard!.height)).toBeGreaterThanOrEqual(12);
    // 인원 탭은 탭 바 위에 "다음: 팀 뽑기" 바가 하나 더 떠 있다. 마지막 행이 그 바에 가려지면 안 된다.
    const nextBar = await page.getByRole('button', { name: /^다음: 팀 뽑기/ }).boundingBox();
    const lastRow = await page.getByTestId('player-row').last().boundingBox();
    expect(nextBar).not.toBeNull();
    expect(lastRow).not.toBeNull();
    expect(lastRow!.y + lastRow!.height).toBeLessThanOrEqual(nextBar!.y);
  });

  test('탭을 직접 바꾸면 스크롤이 맨 위로 돌아간다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    // 도착 탭이 뷰포트보다 길어야 한다. 아니면 scrollTo가 없어도 브라우저가 scrollY를 0으로 clamp해 항상 통과한다.
    await tabOf(page, '코트').click();
    for (let i = 0; i < 10; i++) await addCourt(page);
    await tabOf(page, '인원').click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await tabOf(page, '코트').click();
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test('기록·초기화 시트가 바 위에 뜨고 버튼을 누를 수 있다', async ({ page }) => {
  await page.getByRole('button', { name: '게임 기록 · 초기화' }).click();
  // 개별 초기화는 접혀 있고, 모임 마무리만 바로 보인다
  await expect(page.getByRole('button', { name: '모임 마무리', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '참석 전체 해제' })).toHaveCount(0);
  await page.getByRole('button', { name: /개별 초기화/ }).click();
  await expect(page.getByRole('button', { name: '참석 전체 해제' })).toBeVisible();
  await page.getByRole('button', { name: '참석 전체 해제' }).click({ trial: true });
});

test('[모임 마무리]는 참석 해제와 게임 기록 삭제를 한 번에 한다', async ({ page }, testInfo) => {
  await registerPlayers(page, ['가', '나', '다', '라']);
  await gotoTab(page, testInfo, '코트');
  await addCourt(page);
  await gotoTab(page, testInfo, '팀뽑기');
  await randomButton(page, testInfo).click();
  await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
  await gotoTab(page, testInfo, '대기');
  await page
    .getByRole('button', { name: /코트 1/ })
    .filter({ visible: true })
    .first()
    .click();
  await gotoTab(page, testInfo, '코트');
  await page.getByRole('button', { name: '게임 종료' }).first().click();
  await page.getByRole('button', { name: '종료', exact: true }).click();
  await gotoTab(page, testInfo, '인원');

  // 전제: 4명 참석, 게임 기록 1건
  if (isMobile(testInfo)) await expect(page.getByRole('heading', { name: '오늘 참석 4명' })).toBeVisible();
  else await expect(page.getByRole('button', { name: '참석 4', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '게임 기록 · 초기화' }).click();
  await expect(page.getByText('게임 기록 (1) · 초기화')).toBeVisible();

  await page.getByRole('button', { name: '모임 마무리', exact: true }).click();
  await page.getByRole('button', { name: '마무리', exact: true }).click();

  await expect(page.getByText('게임 기록 (0) · 초기화')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await showView(page, testInfo);
  await expect(page.getByRole('button', { name: '미참석 4', exact: true })).toBeVisible();
});

test('데스크톱: 하단 탭 바 없음, 섹션 모두 보임', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await expect(page.getByRole('tablist', { name: '화면 섹션' })).toBeHidden();
  await expect(randomButton(page, testInfo)).toBeVisible();
  await expect(page.getByRole('button', { name: '코트 추가' })).toBeVisible();

  // 선수 등록 버튼은 카드 본문 액션 줄에 하나 (빈 상태 버튼이 없도록 1명 등록)
  await registerPlayers(page, ['가']);
  const addButtons = page.getByRole('button', { name: '선수 등록' }).filter({ visible: true });
  await expect(addButtons).toHaveCount(1);
  const header = page.getByText(/^인원 풀 \(참석/);
  // 모달이 열리면 배경이 aria-hidden이라 role 쿼리가 못 찾는다 → CSS 셀렉터 사용
  const chip = pool(page).getByRole('checkbox', { name: '가' });
  await expect(chip).toBeVisible();
  await header.click();
  await expect(chip).toBeHidden();
  await expect(addButtons).toHaveCount(0);
  await header.click();
  await expect(chip).toBeVisible();
  await addButtons.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test.describe('게임중 선수를 다음 대기열에', () => {
  // 8명 등록 → 코트 2개 → 랜덤 4명을 코트 1에 배정해 게임중으로 만든다
  async function setupOneCourtPlaying(page: Page, testInfo: TestInfo) {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
    await addCourt(page);
    await gotoTab(page, testInfo, '팀뽑기');
    await randomButton(page, testInfo).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();
  }

  // 직접 선택에서 게임중 1명 + 쉬는 3명을 골라 확정한다
  async function enqueueOnePlayingThreeActive(page: Page, testInfo: TestInfo) {
    await gotoTab(page, testInfo, '팀뽑기');
    const picker = pickerScope(page, testInfo);
    const playingGroup = picker.getByRole('group', { name: '게임중 — 끝나면 바로 다음 게임' });
    // 전제: 토글이 꺼져 있으면 게임중 묶음이 없다
    await expect(playingGroup).toHaveCount(0);
    await setIncludePlaying(page, testInfo, true);
    await expect(playingGroup.locator('button:visible')).toHaveCount(4);
    await playingGroup.locator('button:visible').first().click();
    const activeGroup = picker.getByRole('group', { name: '쉬는 선수' });
    const activeCards = activeGroup.locator('button:visible');
    await activeCards.nth(0).click();
    await activeCards.nth(1).click();
    await activeCards.nth(2).click();
    // 4명이 차면 목록이 미리보기로 바뀌고 확정이 켜진다
    const confirm = page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).last();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    // 준비 단계의 같은 문구 토스트가 아직 남아 있을 수 있어 마지막 것을 본다
    await expect(page.getByText('대기열 1번째로 추가했어요').last()).toBeVisible();
  }

  test('게임중 선수가 든 대기 게임은 그 게임이 끝나야 배정된다', async ({ page }, testInfo) => {
    await setupOneCourtPlaying(page, testInfo);
    await enqueueOnePlayingThreeActive(page, testInfo);

    await gotoTab(page, testInfo, '인원');
    // 게임중이면서 대기 중인 선수는 게임중으로만 센다
    await expect(page.getByText(/^게임중\s*4명?$/)).toBeVisible();
    await expect(page.getByText(/^대기열\s*3명?$/)).toBeVisible();
    await expect(page.getByText('다음 대기', { exact: true }).filter({ visible: true })).toHaveCount(1);

    await gotoTab(page, testInfo, '대기');
    // 멤버가 게임중이면 배정 버튼이 잠겨 있다 (눌러 봐야 거부되므로 처음부터 못 누르게 한다)
    if (isMobile(testInfo)) {
      // 모바일은 안내 문구 대신 비활성 버튼 하나가 "누구 게임 끝나면 시작"을 말한다
      const blocked = page.getByRole('button', { name: /게임 끝나면 시작$/ });
      await expect(blocked).toHaveCount(1);
      await expect(blocked).toBeDisabled();
      await expect(page.getByRole('button', { name: /^코트 \d+$/ })).toHaveCount(0);
    } else {
      await expect(page.getByText(/^게임중: .+ · 끝나면 배정할 수 있어요$/).filter({ visible: true })).toHaveCount(1);
      const assignToCourt2 = page.getByRole('button', { name: /코트 2/ }).filter({ visible: true });
      await expect(assignToCourt2.first()).toBeVisible();
      await expect(assignToCourt2.first()).toBeDisabled();
    }

    await gotoTab(page, testInfo, '코트');
    await page.getByRole('button', { name: '게임 종료' }).first().click();
    await page.getByRole('button', { name: '종료', exact: true }).click();

    await gotoTab(page, testInfo, '인원');
    // 코트 1 게임이 끝나도 대기열에 있는 그 선수는 대기열로 남는다
    await expect(page.getByText(/^대기열\s*4명?$/)).toBeVisible();
    await expect(page.getByText('다음 대기', { exact: true }).filter({ visible: true })).toHaveCount(0);

    await gotoTab(page, testInfo, '대기');
    await expect(page.getByText(/^게임중: |게임 끝나면 시작$/).filter({ visible: true })).toHaveCount(0);
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요').last()).toBeVisible();
  });

  test('대기 취소해도 게임중 선수는 게임중으로 남는다', async ({ page }, testInfo) => {
    await setupOneCourtPlaying(page, testInfo);
    await enqueueOnePlayingThreeActive(page, testInfo);
    await gotoTab(page, testInfo, '대기');
    await cancelFirstQueueItem(page, testInfo);
    await gotoTab(page, testInfo, '인원');
    await expect(page.getByText(/^게임중\s*4명?$/)).toBeVisible();
    // 모바일 칩은 0일 때도 "대기열 0"으로 남는다. 4명이 대기열에 남아 있지 않다는 것만 본다.
    await expect(page.getByText(/^대기열\s*[1-9]\d*명?$/)).toHaveCount(0);
  });

  test('이미 대기열에 있는 선수는 목록에 없고, 토글을 끄면 고른 게임중 선수가 빠진다', async ({ page }, testInfo) => {
    await setupOneCourtPlaying(page, testInfo);
    await enqueueOnePlayingThreeActive(page, testInfo);
    await gotoTab(page, testInfo, '팀뽑기');
    const picker = pickerScope(page, testInfo);
    await setIncludePlaying(page, testInfo, true);
    const playingGroup = picker.getByRole('group', { name: '게임중 — 끝나면 바로 다음 게임' });
    // 게임중 4명 중 1명은 이미 대기열에 있으므로 3명만
    await expect(playingGroup.locator('button:visible')).toHaveCount(3);
    // 쉬는 선수 8-4-3 = 1명
    await expect(picker.getByRole('group', { name: '쉬는 선수' }).locator('button:visible')).toHaveCount(1);
    await playingGroup.locator('button:visible').first().click();
    await expect(page.getByText(pickCountText(testInfo, 1), { exact: true })).toBeVisible();
    await setIncludePlaying(page, testInfo, false);
    await expect(page.getByText(pickCountText(testInfo, 0), { exact: true })).toBeVisible();
  });
});

test.describe('팀 뽑기: 선택 목록 + 랜덤 채우기', () => {
  const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'];
  const HINT = '선수를 탭한 뒤 다른 선수를 탭하면 자리가 바뀝니다';

  // 완성된 4명 미리보기(TeamCourtBox) 영역. 모바일은 힌트가 머리말에 있어 코트 박스를 직접 찾는다.
  const resultArea = (page: Page, testInfo: TestInfo) =>
    isMobile(testInfo)
      ? page.locator('div.flex.overflow-hidden.rounded-xl.border').filter({ visible: true })
      : page.getByText(HINT).filter({ visible: true }).locator('xpath=preceding-sibling::*[1]');
  const namesIn = async (page: Page, testInfo: TestInfo, names: string[]) => {
    const found: string[] = [];
    for (const n of names)
      if ((await resultArea(page, testInfo).getByText(n, { exact: true }).count()) > 0) found.push(n);
    return found;
  };
  const cardOf = (page: Page, testInfo: TestInfo, name: string) =>
    isMobile(testInfo)
      ? page.locator('button[aria-pressed]:visible').filter({ has: page.getByText(name, { exact: true }) })
      : pickerScope(page, testInfo)
          .locator('button:has(svg.lucide-trophy):visible')
          .filter({ has: page.getByText(name, { exact: true }) });

  test('처음부터 선택 목록이 보이고, 체크한 2명을 고정한 채 랜덤으로 채운다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '팀뽑기');
    // 두 버튼 랜딩 화면이 아니라 곧바로 목록이다
    await expect(page.getByRole('button', { name: '직접 선택' })).toHaveCount(0);
    await expect(page.getByText(pickCountText(testInfo, 0), { exact: true })).toBeVisible();
    await cardOf(page, testInfo, 'Ann').click();
    await cardOf(page, testInfo, 'Bob').click();
    await expect(page.getByText(pickCountText(testInfo, 2), { exact: true })).toBeVisible();
    await randomButton(page, testInfo).click();
    // 결과 화면 전제: 목록은 사라지고 4명 미리보기
    await expect(page.getByText(HINT).filter({ visible: true })).toBeVisible();
    await expect(page.getByText(pickCountText(testInfo, 2), { exact: true })).toHaveCount(0);
    // 나머지 4명 중 2명이 무작위라 한 번으로는 우연히 통과할 수 있어 여러 번 다시 뽑는다
    const others = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const found = await namesIn(page, testInfo, NAMES);
      expect(found).toHaveLength(4);
      expect(found).toContain('Ann');
      expect(found).toContain('Bob');
      found.filter((n) => n !== 'Ann' && n !== 'Bob').forEach((n) => others.add(n));
      await page.getByRole('button', { name: '다시 뽑기' }).click();
    }
    // 고정이 아닌 자리는 실제로 바뀐다(고정 2명 외에 3명 이상이 등장)
    expect(others.size).toBeGreaterThan(2);
  });

  test('모바일 정렬: 3개 옵션이 항상 보이고 44px이며, 누르면 순서와 안내 문구가 바뀐다', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo), '모바일 전용 분할 버튼');
    await registerPlayers(page, ['다', '가', '나', '라']);
    await gotoTab(page, testInfo, '팀뽑기');
    const group = page.getByRole('group', { name: '정렬' });
    await expect(page.getByText('정렬', { exact: true })).toBeVisible();
    await expect(page.getByText('순서 바꾸기')).toHaveCount(0);
    for (const label of ['대기시간순', '가나다순', '게임수순']) {
      const o = group.getByRole('button', { name: label });
      await expect(o).toBeVisible();
      await expect.poll(async () => (await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(group.getByRole('button', { name: '대기시간순' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('오래 쉰 선수가 위에 있어요. 탭해서 고르세요')).toBeVisible();
    const rows = page.locator('button[class*="h-[60px]"]:visible');
    await expect(rows).toHaveCount(4);
    // 전제: 대기시간순에서는 '가'가 맨 위가 아니다
    await expect(rows.first()).not.toContainText('가');
    await group.getByRole('button', { name: '가나다순' }).click();
    await expect(group.getByRole('button', { name: '가나다순' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('이름 가나다순으로 보여줘요. 탭해서 고르세요')).toBeVisible();
    await expect(rows.first()).toContainText('가');
  });

  test('슬롯 바: 비었을 땐 선수 1~4가 스크롤 없이 보이고, 2명을 고르고 채워도 그 2명이 남아 4명이 된다', async ({
    page,
  }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '팀뽑기');
    const bar = page.getByRole('region', { name: '팀 뽑기 작업' });
    for (const n of [1, 2, 3, 4]) await expect(bar.getByText(`선수 ${n}`, { exact: true })).toBeVisible();
    // 스크롤하지 않아도 뷰포트 안에 있다
    if (isMobile(testInfo)) await expect(bar).toBeInViewport({ ratio: 1 });
    // /game-manager 데스크톱은 패널이 페이지 아래쪽에서 시작해 바 아래 여백이 조금 잘린다. 슬롯 줄과 버튼이 보이면 된다
    else {
      await expect(bar.getByText('선수 4', { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(bar.getByRole('button', { name: '랜덤으로 채우기' })).toBeInViewport({ ratio: 1 });
    }
    await cardOf(page, testInfo, 'Ann').click();
    await cardOf(page, testInfo, 'Bob').click();
    await expect(bar.getByText('2/4명 골랐어요')).toBeVisible();
    await expect(bar.getByText('Ann', { exact: true })).toBeVisible();
    await expect(bar.getByText('Bob', { exact: true })).toBeVisible();
    await randomButton(page, testInfo).click();
    await expect(bar.getByText('4/4명 골랐어요')).toBeVisible();
    await expect(bar.getByText('Ann', { exact: true })).toBeVisible();
    await expect(bar.getByText('Bob', { exact: true })).toBeVisible();
    await expect(bar.getByText(/^선수 [1-4]$/)).toHaveCount(0);
    await expect(bar.getByRole('button', { name: '다시 뽑기' })).toBeVisible();
    // 다시 뽑아도 직접 고른 2명은 그대로다 (남는 자리는 무작위라 한 번으로는 우연히 통과할 수 있어 여러 번 뽑는다)
    for (let i = 0; i < 6; i++) {
      await bar.getByRole('button', { name: '다시 뽑기' }).click();
      await expect(bar.getByText('Ann', { exact: true })).toBeVisible();
      await expect(bar.getByText('Bob', { exact: true })).toBeVisible();
      await expect(bar.getByText('4/4명 골랐어요')).toBeVisible();
    }
    await expect(bar.getByRole('button', { name: '선수 바꾸기' })).toBeVisible();
  });

  test('4명을 직접 고르면 랜덤 버튼이 꺼진다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '팀뽑기');
    await expect(randomButton(page, testInfo)).toBeEnabled();
    for (const n of ['Ann', 'Bob', 'Cat', 'Dan']) await cardOf(page, testInfo, n).click();
    await expect(randomButton(page, testInfo)).toBeDisabled();
  });

  test('"게임중인 선수 포함"을 켜야 게임중 선수가 랜덤 후보에 들어간다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES.slice(0, 5));
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
    await gotoTab(page, testInfo, '팀뽑기');
    await randomButton(page, testInfo).click();
    const playing = await namesIn(page, testInfo, NAMES);
    expect(playing).toHaveLength(4);
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();

    await gotoTab(page, testInfo, '팀뽑기');
    // 전제: 쉬는 선수는 1명뿐이라 그것만으로는 랜덤이 안 된다
    await expect(page.getByText('쉬는 선수가 1명뿐이에요.', { exact: false })).toBeVisible();
    await randomButton(page, testInfo).click();
    await expect(page.getByText('최소 4명의 선수가 필요합니다')).toBeVisible();
    await expect(page.getByText(HINT).filter({ visible: true })).toHaveCount(0);

    await setIncludePlaying(page, testInfo, true);
    await randomButton(page, testInfo).click();
    await expect(page.getByText(HINT).filter({ visible: true })).toBeVisible();
    const found = await namesIn(page, testInfo, NAMES);
    expect(found).toHaveLength(4);
  });
});

test('참석자 선택 모달은 검색으로 목록이 줄어도 크기가 변하지 않는다', async ({ page }, testInfo) => {
  await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal']);
  await gotoTab(page, testInfo, '인원');
  await attendancePickerButton(page, testInfo).filter({ visible: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const rows = dialog.locator('button:has(input[type="checkbox"])');
  await expect(rows).toHaveCount(8);
  // 열릴 때 확대 애니메이션이 끝나 크기가 안정된 뒤에 잰다
  let last = -1;
  await expect
    .poll(async () => {
      const h = (await dialog.boundingBox())!.height;
      const stable = h === last;
      last = h;
      return stable;
    })
    .toBe(true);
  const before = await dialog.boundingBox();
  await dialog.getByPlaceholder('이름 검색').fill('Ann');
  // 전제: 실제로 목록이 줄었다
  await expect(rows).toHaveCount(1);
  const after = await dialog.boundingBox();
  expect(after!.height).toBe(before!.height);
  expect(after!.y).toBe(before!.y);
  await dialog.getByPlaceholder('이름 검색').fill('zzz');
  await expect(dialog.getByText('검색 결과가 없습니다')).toBeVisible();
  expect((await dialog.boundingBox())!.height).toBe(before!.height);
});

test('참석자 선택 모달 상단 칩: 고른 사람이 모이고, 칩 ✕로 빼면 목록 체크도 풀린다', async ({ page }, testInfo) => {
  await registerPlayers(page, ['Ann', 'Bob', 'Cat']);
  await gotoTab(page, testInfo, '인원');
  await attendancePickerButton(page, testInfo).filter({ visible: true }).first().click();
  const dialog = page.getByRole('dialog');
  const chips = dialog.getByLabel('선택한 참석자');
  const annRow = dialog.locator('button:has(input[type="checkbox"])', { hasText: 'Ann' });
  // 전제: 등록한 3명이 모두 참석이라 칩 3개, Ann 체크됨
  await expect(chips.getByRole('button', { name: /선택 해제/ })).toHaveCount(3);
  await expect(annRow.locator('input')).toBeChecked();

  await chips.getByRole('button', { name: 'Ann 선택 해제' }).click();
  await expect(annRow.locator('input')).not.toBeChecked();
  await expect(chips.getByRole('button', { name: /선택 해제/ })).toHaveCount(2);
  await expect(dialog.getByRole('heading', { name: /\(2명\)/ })).toBeVisible();

  // 목록에서 다시 고르면 칩 줄 맨 끝에 붙는다(고른 순서)
  await annRow.click();
  await expect(chips.getByRole('button', { name: /선택 해제/ }).last()).toHaveAccessibleName('Ann 선택 해제');
});

test.describe('인원 풀 카드 다중 선택', () => {
  // 카드를 눌러 고르는 데스크톱 동작이다. 모바일은 '선택' 모드로 따로 검증한다.
  test.beforeEach(async ({}, testInfo) => {
    test.skip(isMobile(testInfo));
  });

  test('화면이 짧아 페이지가 스크롤돼도 선택 바는 스크롤 없이 화면 안에 보인다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바']);
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
    // 전제: 페이지가 화면보다 길다(바가 문서 흐름에 있으면 화면 밖으로 밀려날 수 있는 상황)
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);

    await pool(page).getByRole('checkbox', { name: '가' }).click();
    const box = await bulkBar(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(480);
  });

  test('카드를 누르면 선택만 되고 참석 상태는 그대로다', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    const card = pool(page).getByRole('checkbox', { name: '가' });
    await expect(page.getByRole('button', { name: '참석 2', exact: true })).toBeVisible();
    await expect(card).toHaveAttribute('aria-checked', 'false');
    await expect(bulkBar(page)).toBeHidden();

    await card.click();
    await expect(card).toHaveAttribute('aria-checked', 'true');
    await expect(bulkBar(page).getByText('1명 선택')).toBeVisible();
    await expect(page.getByRole('button', { name: '참석 2', exact: true })).toBeVisible();

    await bulkBar(page).getByRole('button', { name: '전체 선택' }).click();
    await expect(bulkBar(page).getByText('2명 선택')).toBeVisible();

    await bulkBar(page).getByRole('button', { name: '선택 해제' }).click();
    await expect(card).toHaveAttribute('aria-checked', 'false');
    await expect(bulkBar(page)).toBeHidden();
  });

  test('섞인 선택(휴식+대기)은 휴식·게임 복귀 버튼을 모두 숨기고, 같은 상태면 맞는 버튼만 보인다', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    const bar = bulkBar(page);
    const rest = bar.getByRole('button', { name: '휴식', exact: true });
    const resume = bar.getByRole('button', { name: '게임 복귀', exact: true });
    const a = pool(page).getByRole('checkbox', { name: '가' });
    const b = pool(page).getByRole('checkbox', { name: '나' });

    // 가를 휴식으로 만든 뒤(바꾸고 나면 선택은 비워진다) 다시 고른다
    await a.click();
    await expect(rest).toBeVisible();
    await rest.click();
    await expect(a).toContainText('휴식중');
    await expect(a).toHaveAttribute('aria-checked', 'false');
    await a.click();
    // 전제: 휴식 선수만 고르면 게임 복귀만 보인다
    await expect(resume).toBeVisible();
    await expect(rest).toBeHidden();

    // 대기 선수를 더하면 섞이므로 둘 다 사라지고 안내가 뜬다
    await b.click();
    await expect(bar.getByText('2명 선택')).toBeVisible();
    await expect(rest).toBeHidden();
    await expect(resume).toBeHidden();

    // 휴식 선수를 빼면 대기 선수만 남아 휴식이 다시 보인다
    await a.click();
    await expect(rest).toBeVisible();
    await expect(resume).toBeHidden();

    // 참석자 + 미참석자를 같이 고르면 공통으로 바꿀 수 있는 상태가 없어 안내만 뜬다
    const hint = bar.getByText('함께 바꿀 수 있는 상태가 없어요');
    await expect(hint).toBeHidden();
    await bar.getByRole('button', { name: '참석 해제', exact: true }).click(); // 나가 미참석이 된다
    await page.getByRole('button', { name: /^전체/ }).click();
    await expect(page.getByRole('button', { name: '참석 1', exact: true })).toBeVisible();
    await a.click();
    await b.click();
    await expect(bar.getByText('2명 선택')).toBeVisible();
    await expect(hint).toBeVisible();
  });

  test('2명을 한꺼번에 휴식으로 바꾼다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다']);
    const resting = pool(page).getByText('휴식중', { exact: true });
    await expect(resting).toHaveCount(0);
    await pool(page).getByRole('checkbox', { name: '가' }).click();
    await pool(page).getByRole('checkbox', { name: '나' }).click();
    await bulkBar(page).getByRole('button', { name: '휴식', exact: true }).click();
    await expect(page.getByText('2명을 휴식으로 바꿨습니다')).toBeVisible();
    await expect(resting).toHaveCount(2);
    await expect(pool(page).getByRole('checkbox', { name: '가' })).toContainText('휴식중');
    await expect(pool(page).getByRole('checkbox', { name: '나' })).toContainText('휴식중');
    await expect(pool(page).getByRole('checkbox', { name: '다' })).not.toContainText('휴식중');
    // 바꾼 뒤에는 선택이 비워져 다음 동작을 처음부터 고를 수 있다
    await expect(pool(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(bulkBar(page)).toBeHidden();
  });

  test('수정 모달의 삭제로 선수를 지운다 (카드에는 삭제 버튼이 없다)', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    const card = pool(page).getByRole('checkbox', { name: '가' });
    await expect(card).toBeVisible();
    await expect(pool(page).getByRole('button', { name: '삭제' })).toHaveCount(0);

    // 수정 버튼은 선택을 토글하지 않는다
    await card.getByRole('button', { name: '수정' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // 모달이 열리면 배경이 aria-hidden이라 role 쿼리가 못 찾는다 → CSS 셀렉터 사용
    await expect(page.locator('[role="checkbox"][aria-label="가"]')).toHaveAttribute('aria-checked', 'false');
    await dialog.getByRole('button', { name: '삭제', exact: true }).click();
    await page
      .getByRole('alertdialog')
      .or(page.getByRole('dialog'))
      .getByRole('button', { name: '삭제', exact: true })
      .click();
    await expect(page.getByText('선수가 삭제되었습니다')).toBeVisible();
    await expect(card).toBeHidden();
    await expect(pool(page).getByRole('checkbox', { name: '나' })).toBeVisible();
  });
});

test('대기열 항목을 위/아래로 옮기면 순서가 바뀌고, 맨 위·맨 아래 항목은 해당 방향이 잠긴다', async ({
  page,
}, testInfo) => {
  await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아', '자', '차', '카', '타']);
  for (let i = 0; i < 3; i++) {
    await gotoTab(page, testInfo, '팀뽑기');
    await randomButton(page, testInfo).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByText(`대기열 ${i + 1}번째로 추가했어요`)).toBeVisible();
  }
  await gotoTab(page, testInfo, '대기');

  // 이동 버튼이 있는 카드가 곧 대기열 항목이다
  const cards = queueItems(page, testInfo);
  const orderOf = async () => {
    const texts: string[] = [];
    for (const card of await cards.all()) texts.push((await card.textContent()) ?? '');
    // 번호 배지(1,2,3)와 대기 시간 배지는 제외하고 선수 이름 구성만 비교한다
    return texts.map((t) => t.replace(/방금 추가 · \d+번째|\d+|최장.*?(분|방금|시간)|게임중.*/g, '').trim());
  };

  // 전제: 3개가 쌓였고 서로 다른 팀이다
  await expect(cards).toHaveCount(3);
  const [a, b, c] = await orderOf();
  expect(new Set([a, b, c]).size).toBe(3);
  await expect(cards.nth(0).getByRole('button', { name: '위로 이동' })).toBeDisabled();
  await expect(cards.nth(0).getByRole('button', { name: '아래로 이동' })).toBeEnabled();
  await expect(cards.nth(2).getByRole('button', { name: '아래로 이동' })).toBeDisabled();
  await expect(cards.nth(2).getByRole('button', { name: '위로 이동' })).toBeEnabled();

  // 2번째를 위로 → b, a, c
  await cards.nth(1).getByRole('button', { name: '위로 이동' }).click();
  await expect.poll(orderOf).toEqual([b, a, c]);
  // 1번째(b)를 아래로 → a, b, c
  await cards.nth(0).getByRole('button', { name: '아래로 이동' }).click();
  await expect.poll(orderOf).toEqual([a, b, c]);
  // 1번째(a)를 아래로 두 번 → b, c, a, 그리고 마지막 항목은 아래로 이동이 잠긴다
  await cards.nth(0).getByRole('button', { name: '아래로 이동' }).click();
  await expect.poll(orderOf).toEqual([b, a, c]);
  await cards.nth(1).getByRole('button', { name: '아래로 이동' }).click();
  await expect.poll(orderOf).toEqual([b, c, a]);
  await expect(cards.nth(2).getByRole('button', { name: '아래로 이동' })).toBeDisabled();
  await expect(cards.nth(0).getByRole('button', { name: '위로 이동' })).toBeDisabled();
});

test.describe('처음 쓰는 운영자를 위한 흐름', () => {
  const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Han'];

  /** 랜덤 4명을 뽑아 대기열에 넣는다 */
  async function enqueueRandom(page: Page, testInfo: TestInfo) {
    await gotoTab(page, testInfo, '팀뽑기');
    await randomButton(page, testInfo).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
  }

  test('빈 코트의 [다음 게임 넣기]는 대기열 맨 앞 게임을 그 코트에 넣는다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES.slice(0, 4));
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);

    // 전제: 대기열이 비어 있으면 버튼 대신 안내만 있다
    const nextButton = page.getByRole('button', { name: '다음 게임 넣기' }).filter({ visible: true });
    await expect(noAssignableText(page)).toBeVisible();
    await expect(nextButton).toHaveCount(0);

    await enqueueRandom(page, testInfo);
    await gotoTab(page, testInfo, '코트');
    await expect(nextButton).toBeVisible();
    await expect(noAssignableText(page)).toHaveCount(0);
    await nextButton.click();

    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toBeVisible();
    await expect(nextButton).toHaveCount(0);
  });

  test('쉬는 선수가 부족하면 [게임중인 선수 포함] 안내 버튼이 토글을 켠다', async ({ page }, testInfo) => {
    // 모바일엔 안내 버튼 대신 머리말의 '게임중 포함' 스위치와 안내 문구뿐이다. 스위치는 위 테스트들이 검증한다.
    test.skip(isMobile(testInfo));
    await registerPlayers(page, NAMES.slice(0, 5));
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
    await enqueueRandom(page, testInfo);
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();

    await gotoTab(page, testInfo, '팀뽑기');
    const picker = page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
    const checkbox = picker.getByRole('checkbox', { name: '게임중인 선수 포함' });
    const hintButton = picker.getByRole('button', { name: '게임중인 선수 포함' });
    // 전제: 토글은 꺼져 있고, 쉬는 선수 1명뿐이라는 안내와 버튼이 보인다
    await expect(checkbox).not.toBeChecked();
    await expect(picker.getByText('쉬는 선수가 1명뿐이에요. 게임중인 선수도 고를 수 있어요')).toBeVisible();
    await hintButton.click();
    await expect(checkbox).toBeChecked();
    await expect(hintButton).toHaveCount(0);
  });

  test('[모임 마무리]는 진행 중인 게임과 대기열도 정리한다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
    // 게임 1: 코트에 배정, 게임 2: 대기열에 남김
    await enqueueRandom(page, testInfo);
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();
    await enqueueRandom(page, testInfo);

    // 전제: 코트에 진행 중인 게임, 대기열에 1게임
    await gotoTab(page, testInfo, '코트');
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(1);
    await gotoTab(page, testInfo, '대기');
    await expect(queueItems(page, testInfo).filter({ visible: true })).toHaveCount(1);

    await page.getByRole('button', { name: '게임 기록 · 초기화' }).click();
    await page.getByRole('button', { name: '모임 마무리', exact: true }).click();
    await expect(
      page.getByRole('alertdialog').or(page.getByRole('dialog')).getByText('진행 중인 게임과 대기열을 모두 정리하고'),
    ).toBeVisible();
    await page.getByRole('button', { name: '마무리', exact: true }).click();
    await expect(page.getByText('게임 기록 (0) · 초기화')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(queueItems(page, testInfo).filter({ visible: true })).toHaveCount(0);
    await gotoTab(page, testInfo, '코트');
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(0);
    await expect(noAssignableText(page)).toBeVisible();
    await gotoTab(page, testInfo, '인원');
    await showView(page, testInfo);
    await expect(page.getByRole('button', { name: '미참석 8', exact: true })).toBeVisible();
  });
});

test.describe('모바일 운영 흐름', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!isMobile(testInfo));
  });

  /** 인원 탭의 일괄 변경 바 */
  const bar = (page: Page) => page.getByRole('region', { name: '선택한 선수 일괄 변경' });
  const rowOf = (page: Page, name: string) => page.getByTestId('player-row').filter({ hasText: name });

  test('행을 짧게 누르면 아무 일도 없고, 연필 버튼만 수정 창을 연다', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    // 전제: 선택 모드가 아니고 행 2개가 보인다
    await expect(page.getByTestId('player-row')).toHaveCount(2);
    await expect(page.getByRole('button', { name: '완료', exact: true })).toHaveCount(0);

    // 이름 쪽을 짧게 눌러도 아무것도 열리거나 선택되지 않는다
    await rowOf(page, '가').getByText('가', { exact: true }).click();
    await rowOf(page, '가').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '완료', exact: true })).toHaveCount(0);
    await expect(rowOf(page, '가')).toContainText('쉬는 중');

    // 연필 버튼은 44px 이상이고 수정 창을 연다
    const pencil = rowOf(page, '가').getByRole('button', { name: '가 수정' });
    const box = await pencil.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await pencil.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('input').first()).toHaveValue('가');
  });

  test('행을 꾹 누르면 선택 모드가 열리며 그 선수가 골라진다', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    // 전제: 선택 모드가 아니다
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);

    await rowOf(page, '가').click({ delay: 800 });
    await expect(page.getByText('1명 선택됨')).toBeVisible();
    // 손을 뗄 때의 click이 선택을 다시 풀지 않는다
    await expect(page.getByRole('checkbox', { name: '가' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('checkbox', { name: '나' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // 이후 짧게 누르면 평소처럼 고르고 푼다
    await page.getByRole('checkbox', { name: '나' }).click();
    await expect(page.getByText('2명 선택됨')).toBeVisible();
  });

  test('누른 채로 손가락을 움직이면(스크롤) 선택 모드가 열리지 않는다', async ({ page }) => {
    await registerPlayers(page, ['가', '나']);
    const box = (await rowOf(page, '가').boundingBox())!;
    const x = box.x + box.width / 3;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    // 행 안에서만 움직인다(행 밖으로 나가 취소되는 경우와 구분하려고)
    expect(box.height / 2).toBeGreaterThan(15);
    await page.mouse.move(x, y + 15, { steps: 3 });
    await page.waitForTimeout(800);
    await page.mouse.up();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);

    // 대조군: 같은 자리를 움직이지 않고 누르고 있으면 열린다
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    await expect(page.getByText('1명 선택됨')).toBeVisible();
  });

  test('선택 모드에서 참석 해제하면 바로 적용되고, 되돌리기로 이전 상태까지 복원된다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    const undo = page.getByRole('button', { name: '되돌리기' });

    // 먼저 '가'를 휴식으로 바꿔 둔다. 되돌리기가 "무조건 쉬는 중"이 아니라 이전 값을 되살리는지 보려는 전제다.
    await page.getByRole('button', { name: '선택', exact: true }).click();
    await page.getByRole('checkbox', { name: '가' }).click();
    await bar(page).getByRole('button', { name: '휴식', exact: true }).click();
    await expect(page.getByText('1명을 휴식으로 바꿨습니다')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: '가' })).toContainText('휴식중');
    await page.getByText('1명을 휴식으로 바꿨습니다').click(); // 토스트를 닫아 되돌리기 버튼을 하나만 남긴다
    await expect(undo).toHaveCount(0);
    // 바꾼 뒤 선택은 비워지고 선택 모드는 그대로다
    await expect(page.getByText('0명 선택됨')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: '가' })).toHaveAttribute('aria-checked', 'false');

    // 가(휴식) + 나(쉬는 중)를 참석 해제 — 확인 창 없이 바로 적용된다
    await page.getByRole('checkbox', { name: '가' }).click();
    await page.getByRole('checkbox', { name: '나' }).click();
    await expect(page.getByText('2명 선택됨')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    await bar(page).getByRole('button', { name: '참석 해제', exact: true }).click();
    await expect(page.getByRole('dialog').or(page.getByRole('alertdialog'))).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(2);
    await expect(page.getByRole('checkbox', { name: '가' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: '나' })).toHaveCount(0);
    await expect(undo).toBeVisible();

    await undo.click();
    await expect(page.getByText('되돌렸어요')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    // 가는 해제 전 상태(휴식중)로, 나는 쉬는 중으로 돌아온다
    await expect(page.getByRole('checkbox', { name: '가' })).toContainText('휴식중');
    await expect(page.getByRole('checkbox', { name: '나' })).toContainText('쉬는 중');
    // 선택 모드를 끝내면 참석 인원도 4명으로 돌아와 있다
    await page.getByRole('button', { name: '완료', exact: true }).click();
    await expect(page.getByRole('heading', { name: '오늘 참석 4명' })).toBeVisible();
  });

  test('선택 모드: 전체 선택·완료와 더보기, 고정 바는 모두 48px 이상', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    // 전제: 선택 모드 밖에는 일괄 변경 바가 없고, "다음: 팀 뽑기" 바가 있다
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^다음: 팀 뽑기/ })).toBeVisible();
    await page.getByRole('button', { name: '선택', exact: true }).click();
    await expect(page.getByRole('button', { name: /^다음: 팀 뽑기/ })).toHaveCount(0);
    await expect(page.getByText('0명 선택됨')).toBeVisible();
    // 아무도 고르지 않으면 바 버튼은 잠겨 있다
    await expect(bar(page).getByRole('button', { name: '휴식', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '전체 선택' }).click();
    await expect(page.getByText('4명 선택됨')).toBeVisible();
    for (const name of ['휴식', '참석 해제', '더보기']) {
      const box = await bar(page).getByRole('button', { name, exact: true }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
    // 더보기에는 나머지 일괄 동작이 있다
    await bar(page).getByRole('button', { name: '더보기' }).click();
    await expect(page.getByRole('button', { name: '필수 포함', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '완료', exact: true }).click();
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
  });

  test('참석자가 0명이면 하단에 [참석자 체크]만 있다', async ({ page }) => {
    await registerPlayers(page, ['가']);
    await page.getByRole('button', { name: '선택', exact: true }).click();
    await page.getByRole('checkbox', { name: '가' }).click();
    await bar(page).getByRole('button', { name: '참석 해제', exact: true }).click();
    await page.getByRole('button', { name: '완료', exact: true }).click();
    await expect(page.getByRole('heading', { name: '오늘 참석 0명' })).toBeVisible();
    // 머리말과 하단 바가 같은 버튼을 두 번 그리지 않는다
    await expect(page.getByRole('button', { name: '참석자 체크' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^다음: 팀 뽑기/ })).toHaveCount(0);
  });

  test('팀 뽑기: 고정 바가 스크롤 없이 보이고, 4명을 고르면 [대기열에 넣기]가 켜진다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    await tabOf(page, '팀뽑기').click();
    const pickBar = page.getByRole('region', { name: '팀 뽑기 작업' });
    const tabBar = page.getByRole('tablist', { name: '화면 섹션' });
    const confirm = pickBar.getByRole('button', { name: '대기열에 넣기' });
    const rows = page.getByRole('group', { name: '쉬는 선수' }).getByRole('button');

    // 전제: 목록이 화면보다 길어 스크롤해야 끝이 보이지만(바가 흐름 안에 있으면 안 보일 상황), 스크롤 위치는 0이다
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const viewport = page.viewportSize()!;
    const barBox = await pickBar.boundingBox();
    const tabBox = await tabBar.boundingBox();
    expect(barBox!.y).toBeGreaterThan(0);
    expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(tabBox!.y + 1); // 탭 바 바로 위
    expect(tabBox!.y + tabBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    await expect(confirm).toBeDisabled();
    await expect(pickBar.getByText('0/4명 골랐어요')).toBeVisible();
    for (const n of [1, 2, 3, 4]) await expect(pickBar.getByText(`선수 ${n}`, { exact: true })).toBeVisible();

    // 선택해도 행 높이가 변하지 않는다
    const before = (await rows.nth(0).boundingBox())!.height;
    await rows.nth(0).click();
    expect((await rows.nth(0).boundingBox())!.height).toBe(before);
    await rows.nth(1).click();
    await rows.nth(2).click();
    // 3명까지는 꺼져 있고, 바의 슬롯에 고른 이름이 들어간다
    await expect(pickBar.getByText('3/4명 골랐어요')).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect(pickBar.getByText(/^선수 [1-4]$/)).toHaveCount(1);
    await expect(pickBar.getByText('선수 4', { exact: true })).toBeVisible();
    await rows.nth(3).click();
    await expect(pickBar.getByText('4/4명 골랐어요')).toBeVisible();
    await expect(confirm).toBeEnabled();
    const confirmBox = await confirm.boundingBox();
    expect(confirmBox!.height).toBeGreaterThanOrEqual(48);

    // 비우기로 처음으로
    await pickBar.getByRole('button', { name: '비우기' }).click();
    await expect(pickBar.getByText('0/4명 골랐어요')).toBeVisible();
    await expect(confirm).toBeDisabled();
  });

  test('코트 탭: 빈 코트는 원래 순서 그대로 한 줄 행이고, 게임중 코트만 카드다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await tabOf(page, '코트').click();
    for (let i = 0; i < 3; i++) await addCourt(page);
    await expect(page.getByRole('heading', { name: '코트 3개 · 게임중 0' })).toBeVisible();
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    // 가운데 코트(코트 2)에 배정한다
    await page.getByRole('button', { name: '코트 2', exact: true }).click();
    await expect(tabOf(page, '코트')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: '코트 3개 · 게임중 1' })).toBeVisible();

    // 이름 순서: 1(빈) → 2(게임중) → 3(빈). 빈 코트를 따로 모으지 않는다.
    const names = page.getByText(/^코트 [123]$/).filter({ visible: true });
    await expect(names).toHaveCount(3);
    const ys: number[] = [];
    for (const n of await names.all()) ys.push((await n.boundingBox())!.y);
    expect(await names.allTextContents()).toEqual(['코트 1', '코트 2', '코트 3']);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[2]);

    // 빈 코트 둘은 한 줄(약 52px), 게임중 코트는 훨씬 큰 카드
    const emptyRows = page.getByText('비어있음').filter({ visible: true }).locator('xpath=..');
    await expect(emptyRows).toHaveCount(2);
    for (const row of await emptyRows.all()) {
      const h = (await row.boundingBox())!.height;
      expect(h).toBeGreaterThanOrEqual(52);
      expect(h).toBeLessThanOrEqual(64);
    }
    const endBox = await page.getByRole('button', { name: '게임 종료' }).boundingBox();
    expect(endBox!.height).toBeGreaterThanOrEqual(48);
    await expect(page.getByRole('button', { name: '게임 종료' })).toHaveCount(1);
    // 대기열이 비었으니 빈 코트에는 안내용 비활성 버튼
    await expect(noAssignableText(page)).toHaveCount(2);
  });

  test('코트 삭제·이름 수정은 [코트 편집]에서만 되고, 삭제는 확인을 거친다', async ({ page }) => {
    await tabOf(page, '코트').click();
    await addCourt(page);
    await addCourt(page);
    const del = page.getByRole('button', { name: '코트 1 삭제' });
    const rename = page.getByRole('button', { name: '코트 1 이름 수정' });
    // 전제: 편집 모드 밖에는 삭제·수정 버튼이 없다
    await expect(page.getByText('비어있음')).toHaveCount(2);
    await expect(del).toHaveCount(0);
    await expect(rename).toHaveCount(0);

    await page.getByRole('button', { name: '코트 편집' }).click();
    await expect(del).toBeVisible();
    await expect(rename).toBeVisible();
    expect((await del.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    // 삭제와 수정 사이는 8px 이상 떨어져 있다
    const a = (await rename.boundingBox())!;
    const b = (await del.boundingBox())!;
    expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(8);

    // 취소하면 그대로
    await del.click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog.getByText('코트 1을(를) 삭제하시겠습니까?')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('비어있음')).toHaveCount(2);

    // 확인하면 삭제
    await del.click();
    await dialog.getByRole('button', { name: '삭제', exact: true }).click();
    await expect(page.getByText('비어있음')).toHaveCount(1);
    await expect(page.getByText('코트 1', { exact: true })).toHaveCount(0);

    // 편집 완료하면 다시 숨는다
    await page.getByRole('button', { name: '편집 완료' }).click();
    await expect(page.getByRole('button', { name: '코트 2 삭제' })).toHaveCount(0);
  });

  test('대기 탭: 빈 코트는 모두 같은 outline 버튼(48px 이상)이고, 배정하면 코트 탭으로 간다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await tabOf(page, '코트').click();
    await addCourt(page);
    await addCourt(page);
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByRole('heading', { name: '대기열 1게임' })).toBeVisible();
    await expect(page.getByText('빈 코트 2개. 맨 앞 게임부터')).toBeVisible();
    // 빈 코트는 전부 펼쳐져 있고, 어느 하나도 강조(어두운 배경)되지 않는다
    const court1 = page.getByRole('button', { name: '코트 1', exact: true });
    const court2 = page.getByRole('button', { name: '코트 2', exact: true });
    await expect(court1).toBeVisible();
    await expect(court2).toBeVisible();
    await expect(page.getByRole('button', { name: /에서 시작/ })).toHaveCount(0);
    const bg = (b: typeof court1) => b.evaluate((el) => getComputedStyle(el).backgroundColor);
    const bg1 = await bg(court1);
    expect(bg1).toBe(await bg(court2));
    // 어두운 primary가 아니다 (흰 배경)
    expect(bg1).toBe('rgb(255, 255, 255)');
    // 카드가 들어오는 애니메이션(transform)이 끝나야 실제 크기가 잡힌다
    for (const b of [court1, court2]) {
      await expect.poll(async () => (await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    for (const label of ['위로 이동', '아래로 이동', '대기 게임 메뉴']) {
      const button = page.getByRole('button', { name: label });
      // 카드가 들어오는 애니메이션(transform)이 끝나야 실제 크기가 잡힌다
      await expect.poll(async () => (await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
    await court2.click();
    await expect(tabOf(page, '코트')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: '코트 2개 · 게임중 1' })).toBeVisible();
  });

  test('대기 탭: 빈 코트가 없으면 코트 탭으로 보내는 버튼이 있고, 코트가 없으면 추가 입력까지 열린다', async ({
    page,
  }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByRole('heading', { name: '대기열 1게임' })).toBeVisible();

    // 코트가 하나도 없을 때: 버튼 한 번으로 코트 탭 + 코트 이름 입력
    const addInput = page.getByPlaceholder('코트 이름 입력');
    await expect(addInput).toHaveCount(0);
    await expect(page.getByText('코트가 아직 없어요. 코트를 추가해야 게임을 시작할 수 있어요')).toBeVisible();
    await page.getByRole('button', { name: '코트 추가하러 가기' }).click();
    await expect(tabOf(page, '코트')).toHaveAttribute('aria-selected', 'true');
    await expect(addInput).toBeVisible();
    await addInput.fill('코트 1');
    await page.getByRole('button', { name: '추가', exact: true }).click();

    // 빈 코트가 생기면 버튼은 사라지고 코트 버튼으로 바로 시작한다
    await tabOf(page, '대기').click();
    await expect(page.getByRole('button', { name: /코트 추가하러 가기|코트 탭으로 가기/ })).toHaveCount(0);
    await page.getByRole('button', { name: '코트 1', exact: true }).click();
    await expect(page.getByRole('heading', { name: '코트 1개 · 게임중 1' })).toBeVisible();

    // 코트가 모두 게임중일 때: 코트 탭으로만 보낸다(추가 입력은 열지 않는다)
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByRole('heading', { name: '대기열 1게임' })).toBeVisible();
    await expect(page.getByText('빈 코트가 없어요. 코트 탭에서 끝난 게임을 종료하면 시작할 수 있어요')).toBeVisible();
    await page.getByRole('button', { name: '코트 탭으로 가기' }).click();
    await expect(tabOf(page, '코트')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: '코트 1개 · 게임중 1' })).toBeVisible();
    await expect(addInput).toHaveCount(0);
  });

  test('되돌리기: 그사이 대기열에 들어간 선수는 덮어쓰지 않고 건너뛴다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await page.getByRole('button', { name: '선택', exact: true }).click();
    await page.getByRole('button', { name: '전체 선택' }).click();
    await bar(page).getByRole('button', { name: '휴식', exact: true }).click();
    await expect(page.getByText('4명을 휴식으로 바꿨습니다')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: '가' })).toContainText('휴식중');
    // 5초 안에 게임 복귀 → 팀 뽑기 → 대기열 (체험판은 상태를 그대로 저장하므로 되돌리면 이중 배정이 된다)
    // 휴식으로 바꾸며 선택이 비워졌으니 다시 고른다
    await page.getByRole('button', { name: '전체 선택' }).click();
    await bar(page).getByRole('button', { name: '더보기' }).click();
    await page.getByRole('button', { name: '게임 복귀' }).click();
    await page.getByRole('button', { name: '완료', exact: true }).click();
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByText(/대기열 1번째로 추가했어요/)).toBeVisible();

    // 첫 토스트의 되돌리기는 다른 토스트 뒤에 겹쳐 있어 실제 클릭 대신 이벤트를 보낸다.
    const undo = page.getByRole('button', { name: '되돌리기' });
    await expect(undo).toHaveCount(1);
    await undo.dispatchEvent('click');
    await expect(page.getByText('이미 상태가 바뀌어서 되돌리지 않았어요')).toBeVisible();

    await tabOf(page, '인원').click();
    // 4명 모두 여전히 대기열 상태이고, 휴식·쉬는 중으로 덮어써지지 않았다
    await expect(page.getByText(/^대기열\s*4$/)).toBeVisible();
    await expect(page.getByText(/^쉬는 중\s*0$/)).toBeVisible();
    await expect(page.getByTestId('player-row').filter({ hasText: '대기열' })).toHaveCount(4);
  });

  test('코트 삭제: 확인 창을 기다리는 사이 게임이 올라간 코트는 지워지지 않는다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await tabOf(page, '코트').click();
    await addCourt(page);
    await tabOf(page, '팀뽑기').click();
    await page.getByRole('button', { name: '랜덤으로 채우기' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await tabOf(page, '코트').click();
    await page.getByRole('button', { name: '코트 편집' }).click();
    await page.getByRole('button', { name: '코트 1 삭제' }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog.getByText('코트 1을(를) 삭제하시겠습니까?')).toBeVisible();

    // 확인 창이 떠 있는 동안 코트 1에 대기 게임을 배정한다(다른 운영자·진행 중이던 배정을 흉내). 화면 밖 탭의 버튼에 이벤트를 보낸다.
    await page.locator('button', { hasText: /^코트 1$/ }).dispatchEvent('click');
    await dialog.getByRole('button', { name: '삭제', exact: true }).click();

    await expect(page.getByText('게임중인 코트는 삭제할 수 없습니다')).toBeVisible();
    await page.getByRole('button', { name: '편집 완료' }).click();
    await expect(page.getByRole('heading', { name: '코트 1개 · 게임중 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: '게임 종료' })).toHaveCount(1);
  });
});

test('게임중 코트의 [대기열로 되돌리기]: 같은 4명이 원래 자리로 돌아오고 대기 시간이 이어진다', async ({
  page,
}, testInfo) => {
  const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Han'];
  await registerPlayers(page, NAMES);
  // 대기 시간이 분 단위로 보이도록 모두 8분 전부터 쉰 것으로 바꿔 둔다(방금과 구별되게).
  await page.evaluate(() => {
    const key = 'game-manager-players';
    const eightMin = new Date(Date.now() - 8 * 60_000).toISOString();
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    localStorage.setItem(key, JSON.stringify(list.map((p: object) => ({ ...p, waitingSince: eightMin }))));
  });
  await page.reload();
  if (isMobile(testInfo)) await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });

  await gotoTab(page, testInfo, '코트');
  await addCourt(page);
  const namesOf = async (locator: ReturnType<Page['locator']>) => {
    const text = (await locator.textContent()) ?? '';
    return NAMES.filter((n) => text.includes(n)).join(',');
  };
  const items = queueItems(page, testInfo).filter({ visible: true });
  for (let i = 0; i < 2; i++) {
    await gotoTab(page, testInfo, '팀뽑기');
    await randomButton(page, testInfo).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
    await expect(page.getByText(`대기열 ${i + 1}번째로 추가했어요`).last()).toBeVisible();
  }
  await gotoTab(page, testInfo, '대기');
  await expect(items).toHaveCount(2);
  const gameA = await namesOf(items.nth(0));
  const gameB = await namesOf(items.nth(1));
  expect(gameA).not.toBe(gameB);
  // 전제: 대기열에서는 최장 8분으로 보인다
  await expect(items.nth(0)).toContainText('최장 8분');

  await page
    .getByRole('button', { name: /코트 1/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();
  await gotoTab(page, testInfo, '코트');
  await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(1);
  await gotoTab(page, testInfo, '대기');
  await expect(items).toHaveCount(1);
  await gotoTab(page, testInfo, '코트');

  // 되돌리기: 확인 창 없이 바로 된다
  await page
    .getByRole('button', { name: isMobile(testInfo) ? '코트 1 메뉴' : '더보기' })
    .filter({ visible: true })
    .click();
  await page.getByRole('menuitem', { name: '대기열로 되돌리기' }).click();
  await expect(page.getByText('코트 1 게임을 대기열로 되돌렸습니다')).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // 코트는 비었다
  await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '다음 게임 넣기' }).filter({ visible: true })).toBeVisible();
  // 대기열: 같은 4명이 원래 자리(맨 앞)로, 그 뒤에 B
  await gotoTab(page, testInfo, '대기');
  await expect(items).toHaveCount(2);
  expect(await namesOf(items.nth(0))).toBe(gameA);
  expect(await namesOf(items.nth(1))).toBe(gameB);
  // 대기 시간이 이어진다(방금으로 리셋되지 않는다)
  await expect(items.nth(0)).toContainText('최장 8분');
  await expect(items.nth(0)).not.toContainText('최장 방금');
  // 선수들은 게임중이 아니다
  await gotoTab(page, testInfo, '인원');
  await expect(page.getByText(/^게임중\s*0명?$/)).toBeVisible();
  await expect(page.getByText(/^대기열\s*8명?$/)).toBeVisible();
});

test.describe('팀 뽑기: 같이 친 이력 확인과 추천 채우기', () => {
  const cardOf = (page: Page, testInfo: TestInfo, name: string) =>
    isMobile(testInfo)
      ? page.locator('button[aria-pressed]:visible').filter({ has: page.getByText(name, { exact: true }) })
      : pickerScope(page, testInfo)
          .locator('button:has(svg.lucide-trophy):visible')
          .filter({ has: page.getByText(name, { exact: true }) });
  const bar = (page: Page) => page.getByRole('region', { name: '팀 뽑기 작업' });
  const panel = (page: Page) => page.getByRole('region', { name: '뽑기 확인' });

  async function pickByName(page: Page, testInfo: TestInfo, names: string[]) {
    for (const n of names) await cardOf(page, testInfo, n).click();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
  }

  /** 4명을 직접 골라 코트 1에 올렸다가 바로 끝낸다(코트는 이미 1개 있어야 한다). */
  async function playAndEnd(page: Page, testInfo: TestInfo, names: string[]) {
    await gotoTab(page, testInfo, '팀뽑기');
    await pickByName(page, testInfo, names);
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).last().click();
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요').last()).toBeVisible();
    await gotoTab(page, testInfo, '코트');
    await page.getByRole('button', { name: '게임 종료' }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: '종료', exact: true }).click();
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(0);
    await gotoTab(page, testInfo, '팀뽑기');
  }

  async function setupCourt(page: Page, testInfo: TestInfo) {
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
  }

  test('추천으로 채우기는 4명을 채우고, 그 버튼만 다시 뽑기로 바뀐다', async ({ page }, testInfo) => {
    await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
    await gotoTab(page, testInfo, '팀뽑기');
    await expect(bar(page).getByText('0/4명 골랐어요')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '다시 뽑기' })).toHaveCount(0);
    await bar(page).getByRole('button', { name: '추천으로 채우기' }).click();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '다시 뽑기' })).toHaveCount(1);
    await expect(bar(page).getByRole('button', { name: '랜덤으로 채우기' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '추천으로 채우기' })).toHaveCount(0);
    // 같은 고정 인원(없음)으로 랜덤을 눌러도 채워지고, 이번엔 랜덤 쪽이 다시 뽑기가 된다
    await bar(page).getByRole('button', { name: '랜덤으로 채우기' }).click();
    await expect(bar(page).getByRole('button', { name: '추천으로 채우기' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '다시 뽑기' })).toHaveCount(1);
    await expect(bar(page).getByRole('button', { name: '랜덤으로 채우기' })).toHaveCount(0);
    if (isMobile(testInfo)) {
      // 세 버튼이 한 줄에 들어가고 48px 이상이며 글자가 잘리지 않는다
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      expect(await noHorizontalScroll(page)).toBe(true);
      for (const name of ['다시 뽑기', '추천으로 채우기', '대기열에 넣기']) {
        const box = (await bar(page).getByRole('button', { name }).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      for (const b of await bar(page).getByRole('button').all()) {
        expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
    }
  });

  test('같은 4명을 다시 뽑으면 확인 패널이 직전 게임 같이를 알려준다', async ({ page }, testInfo) => {
    await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
    await setupCourt(page, testInfo);
    // 게임 전: 처음이라 경고가 없다
    await gotoTab(page, testInfo, '팀뽑기');
    await pickByName(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByText('처음', { exact: true })).toHaveCount(6);
    await expect(panel(page).getByText('직전 게임 같이')).toHaveCount(0);
    await bar(page).getByRole('button', { name: '비우기' }).click();

    await playAndEnd(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await pickByName(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await expect(panel(page).getByText('직전 게임 같이')).toHaveCount(6);
    await expect(panel(page).getByText('같은 게임 1번')).toHaveCount(6);
    await expect(panel(page).getByText('짝 ', { exact: false }).first()).toBeVisible();
    // 방금 끝낸 4명의 대기는 리셋됐으니 쉬던 Eve, Fay가 더 오래 기다렸다
    await expect(panel(page).getByText(/더 오래 기다린 선수가 있어요/)).toContainText('Eve');
    await expect(panel(page).getByText(/더 오래 기다린 선수가 있어요/)).toContainText('Fay');
  });

  test('코트에서 진행 중인 게임은 한 번만 센다', async ({ page }, testInfo) => {
    await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
    await setupCourt(page, testInfo);
    await gotoTab(page, testInfo, '팀뽑기');
    await pickByName(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).last().click();
    await gotoTab(page, testInfo, '대기');
    await page
      .getByRole('button', { name: /코트 1/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page.getByText('코트 1에서 게임을 시작했어요').last()).toBeVisible();

    // 게임을 끝내지 않고, 게임중 선수를 포함해 같은 4명을 다시 고른다
    await gotoTab(page, testInfo, '팀뽑기');
    if (isMobile(testInfo)) await page.getByRole('switch', { name: '게임중 포함' }).click();
    else await pickerScope(page, testInfo).getByLabel('게임중인 선수 포함').check();
    await pickByName(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await expect(panel(page).getByText('직전 게임 같이')).toHaveCount(6);
    await expect(panel(page).getByText('같은 게임 1번')).toHaveCount(6);
    await expect(panel(page).getByText('같은 게임 2번')).toHaveCount(0);
  });

  test('1명을 고르면 후보 행에 고른 선수와의 관계가 보인다', async ({ page }, testInfo) => {
    await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus']);
    await setupCourt(page, testInfo);
    await playAndEnd(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await playAndEnd(page, testInfo, ['Ann', 'Cat', 'Eve', 'Fay']);

    const first = isMobile(testInfo) ? '처음' : '고른 선수와 처음';
    // 전제: 아무도 고르지 않았으면 어느 행에도 표시가 없다
    for (const n of ['Bob', 'Gus']) {
      await expect(cardOf(page, testInfo, n).getByText(first, { exact: true })).toHaveCount(0);
      await expect(cardOf(page, testInfo, n).getByText(/같이 \d번|직전 같이/)).toHaveCount(0);
    }
    await cardOf(page, testInfo, 'Ann').click();
    // Gus는 아무와도 안 쳤다
    await expect(cardOf(page, testInfo, 'Gus').getByText(first, { exact: true })).toBeVisible();
    // Bob은 Ann과 1번 쳤지만 Ann의 직전 게임은 아니다
    await expect(cardOf(page, testInfo, 'Bob').getByText('같이 1번', { exact: true })).toBeVisible();
    // Cat·Eve·Fay는 Ann과 직전 게임에 같이 있었다
    for (const n of ['Cat', 'Eve', 'Fay'])
      await expect(cardOf(page, testInfo, n).getByText('직전 같이', { exact: true })).toBeVisible();
    // 고른 본인 행에는 표시가 없다
    await expect(cardOf(page, testInfo, 'Ann').getByText(/같이|처음/)).toHaveCount(0);
  });

  test('추천은 오래 기다린 선수를 먼저 채운다', async ({ page }, testInfo) => {
    const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal'];
    await registerPlayers(page, NAMES);
    await setupCourt(page, testInfo);
    // Ann~Dan이 한 게임을 치고 끝나면 대기가 리셋돼, Eve~Hal이 더 오래 기다린 상태가 된다
    await playAndEnd(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    // 전제: 8명 모두 쉬는 선수 목록에 있고 아직 아무도 고르지 않았다
    await expect(bar(page).getByText('0/4명 골랐어요')).toBeVisible();
    await expect(
      pickerScope(page, testInfo).getByRole('group', { name: '쉬는 선수' }).locator('button:visible'),
    ).toHaveCount(8);

    await bar(page).getByRole('button', { name: '추천으로 채우기' }).click();
    // 무작위로는 우연히 맞을 확률이 낮도록 여러 번 다시 뽑는다
    for (let i = 0; i < 5; i++) {
      await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
      for (const n of ['Eve', 'Fay', 'Gus', 'Hal']) await expect(bar(page).getByText(n, { exact: true })).toBeVisible();
      for (const n of ['Ann', 'Bob', 'Cat', 'Dan'])
        await expect(bar(page).getByText(n, { exact: true })).toHaveCount(0);
      await expect(panel(page).getByText('오래 기다린 순서대로 골랐어요')).toBeVisible();
      await bar(page).getByRole('button', { name: '다시 뽑기' }).click();
    }
  });
});

test.describe('대기열 항목 선수 바꾸기', () => {
  const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy'];
  const cardOf = (page: Page, testInfo: TestInfo, name: string) =>
    isMobile(testInfo)
      ? page.locator('button[aria-pressed]:visible').filter({ has: page.getByText(name, { exact: true }) })
      : pickerScope(page, testInfo)
          .locator('button:has(svg.lucide-trophy):visible')
          .filter({ has: page.getByText(name, { exact: true }) });
  const bar = (page: Page) => page.getByRole('region', { name: '팀 뽑기 작업' }).filter({ visible: true });
  const banner = (page: Page, n: number) => page.getByText(`대기 ${n}번 게임 수정 중`);

  /** 직접 4명을 골라 대기열에 넣는다. */
  async function queueGame(page: Page, testInfo: TestInfo, names: string[], nth = 1) {
    await gotoTab(page, testInfo, '팀뽑기');
    for (const n of names) await cardOf(page, testInfo, n).click();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
    await bar(page).getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByText(`대기열 ${nth}번째로 추가했어요`)).toBeVisible();
  }

  /** n번째(0부터) 대기 게임의 [선수 바꾸기]. 모바일은 ⋯ 메뉴 안에 있다. */
  async function startEdit(page: Page, testInfo: TestInfo, index: number) {
    await gotoTab(page, testInfo, '대기');
    const item = page.getByTestId('queue-item').nth(index);
    if (isMobile(testInfo)) {
      await item.getByRole('button', { name: '대기 게임 메뉴' }).click();
      await page.getByRole('menuitem', { name: '선수 바꾸기' }).click();
    } else {
      await item.getByRole('button', { name: '선수 바꾸기' }).click();
    }
  }

  test('4명이 미리 선택돼 열리고, Dan을 Eve로 바꾸면 같은 항목에서 선수만 바뀐다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await queueGame(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await gotoTab(page, testInfo, '대기');
    // 전제: 대기 1게임, Dan이 있고 Eve는 없다
    await expect(page.getByTestId('queue-item')).toHaveCount(1);
    await expect(page.getByTestId('queue-item').first().getByText('Dan', { exact: true })).toBeVisible();
    await expect(page.getByTestId('queue-item').first().getByText('Eve', { exact: true })).toHaveCount(0);

    await startEdit(page, testInfo, 0);
    await expect(banner(page, 1)).toBeVisible();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
    for (const n of ['Ann', 'Bob', 'Cat', 'Dan']) await expect(bar(page).getByText(n, { exact: true })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '대기열 수정' })).toBeEnabled();
    await expect(bar(page).getByRole('button', { name: '대기열에 넣기' })).toHaveCount(0);

    // 목록을 열어 Dan을 빼고 Eve를 넣는다 — 대기 중이던 Dan도 후보로 보인다
    await bar(page).getByRole('button', { name: '선수 바꾸기' }).click();
    await cardOf(page, testInfo, 'Dan').click();
    await expect(bar(page).getByText('3/4명 골랐어요')).toBeVisible();
    await cardOf(page, testInfo, 'Eve').click();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
    await bar(page).getByRole('button', { name: '대기열 수정' }).click();

    await expect(page.getByText('대기 1번 게임의 선수를 바꿨어요')).toBeVisible();
    await expect(banner(page, 1)).toHaveCount(0);
    await gotoTab(page, testInfo, '대기');
    const items = page.getByTestId('queue-item');
    await expect(items).toHaveCount(1);
    await expect(items.first().getByText('Eve', { exact: true })).toBeVisible();
    await expect(items.first().getByText('Dan', { exact: true })).toHaveCount(0);

    // Dan은 다시 쉬는 선수로 고를 수 있고, Eve는 대기 중이라 목록에 없다
    await gotoTab(page, testInfo, '팀뽑기');
    await expect(bar(page).getByText('0/4명 골랐어요')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '대기열에 넣기' })).toBeVisible();
    await expect(cardOf(page, testInfo, 'Dan')).toBeVisible();
    await expect(cardOf(page, testInfo, 'Eve')).toHaveCount(0);
  });

  test('첫 번째 항목을 수정해도 첫 번째 자리를 지킨다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await queueGame(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await queueGame(page, testInfo, ['Eve', 'Fay', 'Gus', 'Hal'], 2);
    await gotoTab(page, testInfo, '대기');
    const items = page.getByTestId('queue-item');
    // 전제: 2게임, 순서는 Ann팀 → Eve팀
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByText('Ann', { exact: true })).toBeVisible();
    await expect(items.nth(1).getByText('Eve', { exact: true })).toBeVisible();

    await startEdit(page, testInfo, 0);
    await expect(banner(page, 1)).toBeVisible();
    await bar(page).getByRole('button', { name: '선수 바꾸기' }).click();
    await cardOf(page, testInfo, 'Dan').click();
    await cardOf(page, testInfo, 'Ivy').click();
    await expect(bar(page).getByText('4/4명 골랐어요')).toBeVisible();
    await bar(page).getByRole('button', { name: '대기열 수정' }).click();
    await expect(page.getByText('대기 1번 게임의 선수를 바꿨어요')).toBeVisible();
    await gotoTab(page, testInfo, '대기');
    // 수정한 항목이 그대로 첫 번째이고, 두 번째는 Eve팀 그대로
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByText('Ann', { exact: true })).toBeVisible();
    await expect(items.nth(0).getByText('Ivy', { exact: true })).toBeVisible();
    await expect(items.nth(0).getByText('Dan', { exact: true })).toHaveCount(0);
    await expect(items.nth(1).getByText('Eve', { exact: true })).toBeVisible();
    await expect(items.nth(1).getByText('Ivy', { exact: true })).toHaveCount(0);
  });

  test('다른 대기 게임의 선수는 후보에 없고, 수정 취소는 대기열을 그대로 둔다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await queueGame(page, testInfo, ['Ann', 'Bob', 'Cat', 'Dan']);
    await queueGame(page, testInfo, ['Eve', 'Fay', 'Gus', 'Hal'], 2);
    await startEdit(page, testInfo, 0);
    await expect(banner(page, 1)).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '대기열 수정' })).toBeVisible();

    // 수정 중에도 다른 항목(Eve팀)은 후보가 아니다
    await bar(page).getByRole('button', { name: '선수 바꾸기' }).click();
    await expect(cardOf(page, testInfo, 'Dan')).toBeVisible();
    await expect(cardOf(page, testInfo, 'Eve')).toHaveCount(0);
    await cardOf(page, testInfo, 'Dan').click();
    await expect(bar(page).getByText('3/4명 골랐어요')).toBeVisible();

    await page.getByRole('button', { name: '수정 취소' }).filter({ visible: true }).click();
    await expect(banner(page, 1)).toHaveCount(0);
    await expect(bar(page).getByText('0/4명 골랐어요')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '대기열에 넣기' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '대기열 수정' })).toHaveCount(0);

    await gotoTab(page, testInfo, '대기');
    const items = page.getByTestId('queue-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByText('Dan', { exact: true })).toBeVisible();
    await expect(items.nth(1).getByText('Eve', { exact: true })).toBeVisible();
  });
});
