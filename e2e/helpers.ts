import { expect, type Page, type TestInfo } from '@playwright/test';

/** 체험판에서 선수를 등록한다. 모달은 한 번만 열고, 이름마다 채워 [추가]로 목록에 모은 뒤 한 번에 등록한다(성공하면 모달이 닫힌다). */
export async function registerPlayers(page: Page, names: string[], genders: ('male' | 'female')[] = []) {
  await page.getByRole('button', { name: '선수 등록' }).filter({ visible: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (const [i, name] of names.entries()) {
    await dialog.locator('#player-name').fill(name);
    const gender = genders[i] ?? (i % 2 === 0 ? 'male' : 'female');
    await dialog.locator('#player-gender').selectOption(gender);
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
  }
  await dialog.getByRole('button', { name: `${names.length}명 등록` }).click();
  await expect(page.getByText(`${names.length}명을 등록했어요`)).toBeVisible();
  await expect(dialog).toBeHidden();
}

/** 코트 1개를 기본 이름으로 추가한다. */
export async function addCourt(page: Page) {
  await page.getByRole('button', { name: '코트 추가' }).click();
  await page.getByRole('button', { name: '추가', exact: true }).click();
}

export async function noHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

export type TabLabel = '인원' | '팀뽑기' | '대기' | '코트';
const TAB_TEXT: Record<TabLabel, string> = { 인원: '① 인원', 팀뽑기: '② 팀 뽑기', 대기: '③ 대기', 코트: '④ 코트' };

export const isMobile = (testInfo: TestInfo) => testInfo.project.name === 'mobile';

/** 모바일 하단 탭 버튼. 이름은 "① 인원 11"처럼 번호·보조 줄이 붙는다. */
export function tabOf(page: Page, label: TabLabel) {
  return page.getByRole('tab', { name: new RegExp(`^${TAB_TEXT[label]}`) });
}

/** mobile 프로젝트에서만 하단 탭을 누른다(desktop은 모든 섹션이 보이므로 no-op). */
export async function gotoTab(page: Page, testInfo: TestInfo, label: TabLabel) {
  if (!isMobile(testInfo)) return;
  await tabOf(page, label).click();
}

/** 랜덤으로 채우는 버튼. 데스크톱 헤더와 모바일 하단 바 모두 '랜덤으로 채우기'. */
// 데스크톱·모바일 라벨이 같아져 testInfo는 쓰지 않지만 호출부 시그니처는 유지한다
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function randomButton(page: Page, _testInfo?: unknown) {
  return page.getByRole('button', { name: '랜덤으로 채우기' });
}

/** 인원 탭의 참석자 일괄 설정 버튼. 데스크톱 '참석자 선택', 모바일 '참석자 체크'. */
export function attendancePickerButton(page: Page, testInfo: TestInfo) {
  return page.getByRole('button', { name: isMobile(testInfo) ? '참석자 체크' : '참석자 선택' });
}

/** 모바일은 필터·정렬이 '보기:' 토글 뒤에 접혀 있다. 펼쳐서 필터 버튼을 누를 수 있게 한다(데스크톱은 no-op). */
export async function showView(page: Page, testInfo: TestInfo) {
  if (!isMobile(testInfo)) return;
  const toggle = page.getByRole('button', { name: /^보기:/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** 팀 뽑기 영역. 데스크톱은 카드, 모바일은 카드 없이 페이지 전체가 한 탭이다. */
export function pickerScope(page: Page, testInfo: TestInfo) {
  return isMobile(testInfo)
    ? page.locator('body')
    : page.locator('div.rounded-xl.border').filter({ hasText: '선수 4명 고르기' });
}

/** "n/4" 선택 개수 문구. 데스크톱 배지 'n/4 선택', 모바일 바 'n/4명 골랐어요'. */
export function pickCountText(testInfo: TestInfo, n: number) {
  return isMobile(testInfo) ? `${n}/4명 골랐어요` : `${n}/4 선택`;
}

/** 게임중 선수 포함 토글을 원하는 상태로 맞춘다. 데스크톱 체크박스, 모바일 스위치. */
export async function setIncludePlaying(page: Page, testInfo: TestInfo, on: boolean) {
  if (isMobile(testInfo)) {
    const sw = page.getByRole('switch', { name: '게임중 포함' });
    if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', String(on));
    return;
  }
  const box = pickerScope(page, testInfo).getByRole('checkbox', { name: '게임중인 선수 포함' });
  if (on) await box.check();
  else await box.uncheck();
}

/** 대기 게임 카드. 모바일은 test id, 데스크톱은 위로 이동 버튼이 든 보라색 카드. */
export function queueItems(page: Page, testInfo: TestInfo) {
  return isMobile(testInfo)
    ? page.getByTestId('queue-item')
    : page.locator('div.border-purple-200').filter({ has: page.getByRole('button', { name: '위로 이동' }) });
}

/** 첫 대기 게임을 취소한다(확인 창까지). 모바일은 ⋯ 메뉴 안에 있다. */
export async function cancelFirstQueueItem(page: Page, testInfo: TestInfo) {
  if (isMobile(testInfo)) {
    await page.getByRole('button', { name: '대기 게임 메뉴' }).first().click();
    await page.getByRole('menuitem', { name: '대기 취소' }).click();
  } else {
    await page.getByTitle('대기 취소').click();
  }
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: '대기 취소' }).click();
}

/** 빈 코트에 넣을 대기 게임이 없을 때의 안내. 데스크톱 문구, 모바일 비활성 버튼. */
export function noAssignableText(page: Page) {
  return page.getByText(/^(넣을 수 있는 대기 게임이 없어요|대기 게임 없음)$/).filter({ visible: true });
}
