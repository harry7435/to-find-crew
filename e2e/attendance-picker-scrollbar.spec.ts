import { test, expect } from '@playwright/test';
import { registerPlayers, gotoTab } from './helpers';

// 헤드리스 기본값(--hide-scrollbars)에선 스크롤바가 자리를 차지하지 않아 이 버그가 재현되지 않는다.
// 실제 데스크톱 브라우저처럼 스크롤바가 공간을 먹게 해서, 참석자 선택 모달 상단 칩 줄이 칩을 잘라먹지 않는지(그러면서 스크롤바는 남아 있는지) 본다.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('참석자 선택 모달 상단 칩이 넘쳐도 스크롤바 때문에 칩이 잘리지 않는다', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '데스크톱의 공간 차지 스크롤바 문제');
  await page.goto('/game-manager');
  await registerPlayers(page, ['Annabel', 'Bobby', 'Catherine', 'Daniel', 'Evelyn', 'Fabian', 'Gustav', 'Harold']);
  await gotoTab(page, testInfo, '인원');
  await page.getByRole('button', { name: '참석자 선택' }).filter({ visible: true }).first().click();
  const row = page.getByRole('dialog').getByLabel('선택한 참석자');
  // 전제: 칩이 줄 너비를 넘친다(가로 스크롤 상황)
  expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  // 칩 높이가 줄의 보이는 높이(clientHeight — 스크롤바 제외) 안에 들어가야 한다
  const [chipHeight, visibleHeight] = await row.evaluate((el) => [
    (el.firstElementChild as HTMLElement).getBoundingClientRect().height,
    el.clientHeight,
  ]);
  expect(chipHeight).toBeLessThanOrEqual(visibleHeight);
  // 스크롤바를 숨기면 PC에서 끌어서 넘길 방법이 없어진다 — 스크롤바가 실제로 자리를 차지(=보임)해야 한다
  expect(await row.evaluate((el) => (el as HTMLElement).offsetHeight - el.clientHeight)).toBeGreaterThan(0);
});
