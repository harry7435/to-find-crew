import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { registerPlayers, addCourt, noHorizontalScroll, gotoTab } from './helpers';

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
  await expect(page.getByRole('button', { name: '참석 4' })).toBeVisible();
  await gotoTab(page, testInfo, '팀뽑기');
  await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeEnabled();
});

test('확정 → 대기열 강조, ▶ 코트 → 코트 강조', async ({ page }, testInfo) => {
  await registerPlayers(page, ['가', '나', '다', '라']);
  await gotoTab(page, testInfo, '코트');
  await addCourt(page);
  await gotoTab(page, testInfo, '팀뽑기');
  await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
  await page.getByRole('button', { name: '대기열에 넣기' }).click();
  await expect(page.getByText('대기열 1번째로 추가했어요')).toBeVisible();
  await expect(page.getByText('방금 추가 · 1번째')).toBeVisible();

  await page.getByRole('button', { name: /코트 1/ }).click();
  await expect(page.getByText('게임 시작', { exact: true })).toBeVisible();
});

test('카드를 골라 [참석 해제]하면 참석 필터 목록에서 빠진다', async ({ page }) => {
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
}) => {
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
    await expect(page.getByRole('tab', { name: /^인원/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeHidden();
    // 선수 0명이면 액션 줄 버튼은 숨고 빈 상태 버튼만 남는다. 다른 곳의 버튼이 새면 2 이상이 된다.
    await expect(page.getByRole('button', { name: '선수 등록' }).filter({ visible: true })).toHaveCount(1);
    await page.getByRole('tab', { name: /^팀뽑기/ }).click();
    await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeVisible();
    await expect(page.getByRole('button', { name: '선수 등록' }).filter({ visible: true })).toHaveCount(0);
  });

  test('확정하면 대기 탭, 배정하면 코트 탭으로 자동 전환', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await page.getByRole('tab', { name: /^코트/ }).click();
    await addCourt(page);
    await page.getByRole('tab', { name: /^팀뽑기/ }).click();
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByRole('tab', { name: /^대기/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('방금 추가 · 1번째')).toBeVisible();
    await page.getByRole('button', { name: /코트 1/ }).click();
    await expect(page.getByRole('tab', { name: /^코트/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('게임 시작', { exact: true })).toBeVisible();
  });

  test('직접 선택 중인 선수가 탭을 오가도 유지된다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라']);
    await page.getByRole('tab', { name: /^팀뽑기/ }).click();
    // 선수 카드 버튼 이름에는 성별 아이콘·게임수가 섞여 있어, 보이는 카드(트로피 아이콘 포함)를 순서로 고른다
    const picker = page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
    const cards = picker.locator('button:has(svg.lucide-trophy):visible');
    await cards.nth(0).click();
    await cards.nth(1).click();
    await expect(page.getByText('2/4 선택')).toBeVisible();
    await page.getByRole('tab', { name: /^인원/ }).click();
    await page.getByRole('tab', { name: /^팀뽑기/ }).click();
    await expect(page.getByText('2/4 선택')).toBeVisible();
    // 선택된 선수 카드에만 체크 아이콘(lucide-check)이 붙는다
    await expect(picker.locator('button:has(svg.lucide-check)')).toHaveCount(2);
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
  });

  test('탭을 직접 바꾸면 스크롤이 맨 위로 돌아간다', async ({ page }) => {
    await registerPlayers(page, ['가', '나', '다', '라', '마', '바', '사', '아']);
    // 도착 탭이 뷰포트보다 길어야 한다. 아니면 scrollTo가 없어도 브라우저가 scrollY를 0으로 clamp해 항상 통과한다.
    await page.getByRole('tab', { name: /^코트/ }).click();
    for (let i = 0; i < 8; i++) await addCourt(page);
    await page.getByRole('tab', { name: /^인원/ }).click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.getByRole('tab', { name: /^코트/ }).click();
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
  await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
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
  await expect(page.getByRole('button', { name: '참석 4', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '게임 기록 · 초기화' }).click();
  await expect(page.getByText('게임 기록 (1) · 초기화')).toBeVisible();

  await page.getByRole('button', { name: '모임 마무리', exact: true }).click();
  await page.getByRole('button', { name: '마무리', exact: true }).click();

  await expect(page.getByText('게임 기록 (0) · 초기화')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: '미참석 4', exact: true })).toBeVisible();
});

test('데스크톱: 하단 탭 바 없음, 섹션 모두 보임', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await expect(page.getByRole('tablist', { name: '화면 섹션' })).toBeHidden();
  await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeVisible();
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
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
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
    const picker = page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
    const playingGroup = picker.getByRole('group', { name: '게임중 — 끝나면 바로 다음 게임' });
    // 전제: 토글이 꺼져 있으면 게임중 묶음이 없다
    await expect(playingGroup).toHaveCount(0);
    await picker.getByRole('checkbox', { name: '게임중인 선수 포함' }).check();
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
    await expect(page.getByText(/게임중\s*4명/)).toBeVisible();
    await expect(page.getByText(/대기열\s*3명/)).toBeVisible();
    await expect(page.getByText('다음 대기', { exact: true }).filter({ visible: true })).toHaveCount(1);

    await gotoTab(page, testInfo, '대기');
    await expect(page.getByText(/^게임중: .+ · 끝나면 배정할 수 있어요$/).filter({ visible: true })).toHaveCount(1);
    const assignToCourt2 = page.getByRole('button', { name: /코트 2/ }).filter({ visible: true });
    await assignToCourt2.first().click();
    await expect(page.getByText(/님이 아직 게임중입니다$/)).toBeVisible();
    // 배정이 거부됐으므로 대기 항목이 그대로 있다
    await expect(assignToCourt2.first()).toBeVisible();

    await gotoTab(page, testInfo, '코트');
    await page.getByRole('button', { name: '게임 종료' }).first().click();
    await page.getByRole('button', { name: '종료', exact: true }).click();

    await gotoTab(page, testInfo, '인원');
    // 코트 1 게임이 끝나도 대기열에 있는 그 선수는 대기열로 남는다
    await expect(page.getByText(/대기열\s*4명/)).toBeVisible();
    await expect(page.getByText('다음 대기', { exact: true }).filter({ visible: true })).toHaveCount(0);

    await gotoTab(page, testInfo, '대기');
    await expect(page.getByText(/^게임중: /).filter({ visible: true })).toHaveCount(0);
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
    await page.getByTitle('대기 취소').click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: '대기 취소' }).click();
    await gotoTab(page, testInfo, '인원');
    await expect(page.getByText(/게임중\s*4명/)).toBeVisible();
    await expect(page.getByText(/대기열\s*\d+명/)).toHaveCount(0);
  });

  test('이미 대기열에 있는 선수는 목록에 없고, 토글을 끄면 고른 게임중 선수가 빠진다', async ({ page }, testInfo) => {
    await setupOneCourtPlaying(page, testInfo);
    await enqueueOnePlayingThreeActive(page, testInfo);
    await gotoTab(page, testInfo, '팀뽑기');
    const picker = page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
    await picker.getByRole('checkbox', { name: '게임중인 선수 포함' }).check();
    const playingGroup = picker.getByRole('group', { name: '게임중 — 끝나면 바로 다음 게임' });
    // 게임중 4명 중 1명은 이미 대기열에 있으므로 3명만
    await expect(playingGroup.locator('button:visible')).toHaveCount(3);
    // 쉬는 선수 8-4-3 = 1명
    await expect(picker.getByRole('group', { name: '쉬는 선수' }).locator('button:visible')).toHaveCount(1);
    await playingGroup.locator('button:visible').first().click();
    await expect(page.getByText('1/4 선택')).toBeVisible();
    await picker.getByRole('checkbox', { name: '게임중인 선수 포함' }).uncheck();
    await expect(page.getByText('0/4 선택')).toBeVisible();
  });
});

test.describe('팀 뽑기: 선택 목록 + 랜덤 채우기', () => {
  const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'];
  const HINT = '선수를 탭한 뒤 다른 선수를 탭하면 자리가 바뀝니다';

  // 완성된 4명 미리보기(TeamCourtBox) 영역
  const resultArea = (page: Page) =>
    page.getByText(HINT).filter({ visible: true }).locator('xpath=preceding-sibling::*[1]');
  const namesIn = async (page: Page, names: string[]) => {
    const found: string[] = [];
    for (const n of names) if ((await resultArea(page).getByText(n, { exact: true }).count()) > 0) found.push(n);
    return found;
  };
  const pickerCard = (page: Page) => page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
  const cardOf = (page: Page, name: string) =>
    pickerCard(page)
      .locator('button:has(svg.lucide-trophy):visible')
      .filter({ has: page.getByText(name, { exact: true }) });

  test('처음부터 선택 목록이 보이고, 체크한 2명을 고정한 채 랜덤으로 채운다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '팀뽑기');
    // 두 버튼 랜딩 화면이 아니라 곧바로 목록이다
    await expect(page.getByRole('button', { name: '직접 선택' })).toHaveCount(0);
    await expect(page.getByText('0/4 선택')).toBeVisible();
    await cardOf(page, 'Ann').click();
    await cardOf(page, 'Bob').click();
    await expect(page.getByText('2/4 선택')).toBeVisible();
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    // 결과 화면 전제: 목록은 사라지고 4명 미리보기
    await expect(page.getByText(HINT).filter({ visible: true })).toBeVisible();
    await expect(page.getByText('2/4 선택')).toHaveCount(0);
    // 나머지 4명 중 2명이 무작위라 한 번으로는 우연히 통과할 수 있어 여러 번 다시 뽑는다
    const others = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const found = await namesIn(page, NAMES);
      expect(found).toHaveLength(4);
      expect(found).toContain('Ann');
      expect(found).toContain('Bob');
      found.filter((n) => n !== 'Ann' && n !== 'Bob').forEach((n) => others.add(n));
      await page.getByRole('button', { name: '다시 뽑기' }).click();
    }
    // 고정이 아닌 자리는 실제로 바뀐다(고정 2명 외에 3명 이상이 등장)
    expect(others.size).toBeGreaterThan(2);
  });

  test('4명을 직접 고르면 랜덤 버튼이 꺼진다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES);
    await gotoTab(page, testInfo, '팀뽑기');
    await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeEnabled();
    for (const n of ['Ann', 'Bob', 'Cat', 'Dan']) await cardOf(page, n).click();
    await expect(page.getByRole('button', { name: '랜덤 뽑기 🎲' })).toBeDisabled();
  });

  test('"게임중인 선수 포함"을 켜야 게임중 선수가 랜덤 후보에 들어간다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES.slice(0, 5));
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);
    await gotoTab(page, testInfo, '팀뽑기');
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    const playing = await namesIn(page, NAMES);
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
    await expect(page.getByText('쉬는 선수가 1명뿐이에요. 게임중인 선수도 고를 수 있어요')).toBeVisible();
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    await expect(page.getByText('최소 4명의 선수가 필요합니다')).toBeVisible();
    await expect(page.getByText(HINT).filter({ visible: true })).toHaveCount(0);

    await pickerCard(page).getByRole('checkbox', { name: '게임중인 선수 포함' }).check();
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    await expect(page.getByText(HINT).filter({ visible: true })).toBeVisible();
    const found = await namesIn(page, NAMES);
    expect(found).toHaveLength(4);
  });
});

test('참석자 선택 모달은 검색으로 목록이 줄어도 크기가 변하지 않는다', async ({ page }, testInfo) => {
  await registerPlayers(page, ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal']);
  await gotoTab(page, testInfo, '인원');
  await page.getByRole('button', { name: '참석자 선택' }).filter({ visible: true }).first().click();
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
  await page.getByRole('button', { name: '참석자 선택' }).filter({ visible: true }).first().click();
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

    // 가를 휴식으로 만든 뒤(선택은 유지된다)
    await a.click();
    await expect(rest).toBeVisible();
    await rest.click();
    await expect(a).toContainText('휴식중');
    await expect(a).toHaveAttribute('aria-checked', 'true');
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
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).click();
    await expect(page.getByText(`대기열 ${i + 1}번째로 추가했어요`)).toBeVisible();
  }
  await gotoTab(page, testInfo, '대기');

  // 이동 버튼이 있는 카드가 곧 대기열 항목이다
  const cards = page.locator('div.border-purple-200').filter({ has: page.getByRole('button', { name: '위로 이동' }) });
  const orderOf = async () => {
    const texts: string[] = [];
    for (const card of await cards.all()) texts.push((await card.textContent()) ?? '');
    // 번호 배지(1,2,3)와 대기 시간 배지는 제외하고 선수 이름 구성만 비교한다
    return texts.map((t) => t.replace(/\d+|최장.*?(분|방금|시간)|게임중.*/g, '').trim());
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
    await page.getByRole('button', { name: '랜덤 뽑기 🎲' }).click();
    await page.getByRole('button', { name: '대기열에 넣기' }).filter({ visible: true }).first().click();
  }

  test('빈 코트의 [다음 게임 넣기]는 대기열 맨 앞 게임을 그 코트에 넣는다', async ({ page }, testInfo) => {
    await registerPlayers(page, NAMES.slice(0, 4));
    await gotoTab(page, testInfo, '코트');
    await addCourt(page);

    // 전제: 대기열이 비어 있으면 버튼 대신 안내만 있다
    const nextButton = page.getByRole('button', { name: '다음 게임 넣기' }).filter({ visible: true });
    await expect(page.getByText('대기열에 게임이 없어요').filter({ visible: true })).toBeVisible();
    await expect(nextButton).toHaveCount(0);

    await enqueueRandom(page, testInfo);
    await gotoTab(page, testInfo, '코트');
    await expect(nextButton).toBeVisible();
    await expect(page.getByText('대기열에 게임이 없어요').filter({ visible: true })).toHaveCount(0);
    await nextButton.click();

    await expect(page.getByText('코트 1에서 게임을 시작했어요')).toBeVisible();
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toBeVisible();
    await expect(nextButton).toHaveCount(0);
  });

  test('쉬는 선수가 부족하면 [게임중인 선수 포함] 안내 버튼이 토글을 켠다', async ({ page }, testInfo) => {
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
    await expect(page.getByTitle('대기 취소').filter({ visible: true })).toHaveCount(1);

    await page.getByRole('button', { name: '게임 기록 · 초기화' }).click();
    await page.getByRole('button', { name: '모임 마무리', exact: true }).click();
    await expect(
      page.getByRole('alertdialog').or(page.getByRole('dialog')).getByText('진행 중인 게임과 대기열을 모두 정리하고'),
    ).toBeVisible();
    await page.getByRole('button', { name: '마무리', exact: true }).click();
    await expect(page.getByText('게임 기록 (0) · 초기화')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByTitle('대기 취소').filter({ visible: true })).toHaveCount(0);
    await gotoTab(page, testInfo, '코트');
    await expect(page.getByRole('button', { name: '게임 종료' }).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByText('대기열에 게임이 없어요').filter({ visible: true })).toBeVisible();
    await gotoTab(page, testInfo, '인원');
    await expect(page.getByRole('button', { name: '미참석 8', exact: true })).toBeVisible();
  });
});
