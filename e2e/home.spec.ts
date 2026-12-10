import { test, expect } from '@playwright/test';
import { noHorizontalScroll } from './helpers';

test('홈: 역할별 입구와 보조 기능', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('코트·게임 관리를 한 번에');

  await expect(page.getByRole('link', { name: /모임 만들기/ })).toHaveAttribute('href', '/badminton/create');
  await expect(page.getByRole('link', { name: /코드로 참여하기/ })).toHaveAttribute('href', '/badminton/join');
  // 역할 카드가 보인 뒤(하이드레이션 이후)에도 로그아웃 방문자에게는 '내 모임' 입구가 없어야 한다
  await expect(page.getByRole('link', { name: /내 모임/ })).toHaveCount(0);

  await expect(page.getByText('이 기기에만 저장돼요')).toBeVisible();
  await expect(page.getByText('손가락으로 당첨자를 뽑아요')).toBeVisible();
  // 회귀 방지: '도구' 제목은 의도적으로 제거했고 구분선으로 섹션을 나눈다
  await expect(page.getByText('도구', { exact: true })).toHaveCount(0);
});

test('홈: 모바일 레이아웃', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  const trialButton = page.getByRole('button', { name: '로그인 없이 체험해보기' });
  const pickerButton = page.getByRole('button', { name: '랜덤 뽑기' });
  await expect(trialButton).toBeVisible();
  await expect(pickerButton).toBeVisible();
  const trial = await trialButton.boundingBox();
  const picker = await pickerButton.boundingBox();
  expect(trial).not.toBeNull();
  expect(picker).not.toBeNull();
  expect(Math.abs(trial!.height - picker!.height)).toBeLessThanOrEqual(1);
});

test('홈: DB에 없는 최근 본 모임 ID만 있으면 최근 본 모임 섹션을 그리지 않는다', async ({ page }) => {
  // 사전 조건: 최근 본 모임 ID가 실제로 시드돼 있어야 조회 경로가 탄다
  await page.addInitScript(() => {
    window.localStorage.setItem('guest_favorite_sessions', JSON.stringify(['00000000-0000-0000-0000-000000000000']));
  });
  const queried = page.waitForResponse((res) => res.url().includes('/rest/v1/badminton_sessions'));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  expect(await page.evaluate(() => window.localStorage.getItem('guest_favorite_sessions'))).toContain('0000');
  await queried;
  await expect(page.getByRole('link', { name: /모임 만들기/ })).toBeVisible();
  // 헤더 링크도 같은 글자라 텍스트가 아닌 홈 섹션(region)으로 찾는다
  await expect(page.getByRole('region', { name: '최근 본 모임' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '전체 보기' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /내 모임/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('홈: 이 기기에서 본 모임이 있으면 최근 본 모임 섹션에 보인다', async ({ page }) => {
  // 실제 DB에 기대지 않도록 Supabase 조회 응답을 가짜 모임 하나로 바꾼다
  await page.addInitScript(() => {
    window.localStorage.setItem('guest_favorite_sessions', JSON.stringify(['fake-session-id']));
  });
  await page.route('**/rest/v1/badminton_sessions*', (route) =>
    route.fulfill({
      json: [
        {
          id: 'fake-session-id',
          name: '테스트 모임',
          venue_name: '테스트 체육관',
          session_date: new Date().toISOString(),
          status: 'open',
        },
      ],
    }),
  );
  await page.goto('/');
  const section = page.getByRole('region', { name: '최근 본 모임' });
  await expect(section).toBeVisible();
  await expect(section.getByRole('link', { name: /테스트 모임/ })).toHaveAttribute(
    'href',
    '/badminton/fake-session-id',
  );
  await expect(section.getByRole('link', { name: '전체 보기' })).toHaveAttribute('href', '/badminton/favorites');
});

test('홈: 최근 본 모임 조회가 늦으면 그동안 불러오는 중 자리를 보여준다', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('guest_favorite_sessions', JSON.stringify(['fake-session-id']));
  });
  // 조회 응답을 테스트가 풀어줄 때까지 붙잡아 둔다
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/rest/v1/badminton_sessions*', async (route) => {
    await held;
    await route.fulfill({
      json: [
        {
          id: 'fake-session-id',
          name: '테스트 모임',
          venue_name: '테스트 체육관',
          session_date: new Date().toISOString(),
          status: 'open',
        },
      ],
    });
  });
  await page.goto('/');

  const loading = page.getByRole('status').filter({ hasText: '최근 본 모임' });
  const section = page.getByRole('region', { name: '최근 본 모임' });
  // 응답 전: 빈칸이 아니라 자리 표시가 보이고, 실제 목록은 아직 없다
  await expect(loading).toBeVisible();
  await expect(section).toHaveCount(0);

  release();
  await expect(section).toBeVisible();
  await expect(loading).toHaveCount(0);
});
