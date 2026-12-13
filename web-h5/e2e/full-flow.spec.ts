import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '../docs/screenshots');
const REPORT_PATH = path.join(SCREENSHOT_DIR, 'layout-check-report.json');

interface LayoutCheckEntry {
  screen: string;
  width: number;
  height: number;
  fontScalePct: number;
  scrollWidth: number;
  clientWidth: number;
  overflowX: boolean;
  aiBannerVisible: boolean;
  screenshot: string;
}

const layoutReport: LayoutCheckEntry[] = [];

async function assertAiBannerVisible(page: Page) {
  const banner = page.getByTestId('ai-identity-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('本服务由 AI 提供 · 可随时转人工');
}

async function captureFullResponsiveMatrix(page: Page, screen: string, prefix: string) {
  const viewports: Array<[number, number]> = [
    [375, 812],
    [390, 844],
    [414, 896],
  ];
  for (const [w, h] of viewports) {
    await checkLayoutAndCapture(page, screen, w, h, 100, `${prefix}-${w}w-100pct.png`);
    await checkLayoutAndCapture(page, screen, w, h, 150, `${prefix}-${w}w-150pct.png`);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '100%';
  });
}

async function checkLayoutAndCapture(
  page: Page,
  screen: string,
  width: number,
  height: number,
  fontScalePct: number,
  filename: string
) {
  await page.setViewportSize({ width, height });
  await page.evaluate((pct) => {
    document.documentElement.style.fontSize = `${pct}%`;
    window.scrollTo(0, 0);
  }, fontScalePct);
  await page.waitForTimeout(150);

  await assertAiBannerVisible(page);

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  const overflowX = metrics.scrollWidth > metrics.clientWidth;

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, filename),
    fullPage: true,
  });

  layoutReport.push({
    screen,
    width,
    height,
    fontScalePct,
    scrollWidth: metrics.scrollWidth,
    clientWidth: metrics.clientWidth,
    overflowX,
    aiBannerVisible: true,
    screenshot: `docs/screenshots/${filename}`,
  });

  expect(
    overflowX,
    `Horizontal overflow detected on ${screen} @ ${width}px (${fontScalePct}% font): scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
  ).toBe(false);
}

test.describe('Rider Recruit Candidate H5 - Complete Acceptance Suite (AC1-AC7)', () => {
  test.afterAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    fs.writeFileSync(
      REPORT_PATH,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          totalChecks: layoutReport.length,
          allPassed: layoutReport.every((r) => !r.overflowX && r.aiBannerVisible),
          checks: layoutReport,
        },
        null,
        2
      ),
      'utf-8'
    );
  });

  test('AC2 & AC3: Consent gate blocks unchecked start, reject hotline exit works, consent metadata submits', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/?source_channel=poster_qr_01');
    await assertAiBannerVisible(page);
    await expect(page.getByTestId('source-channel-badge')).toContainText('poster_qr_01');

    // Unchecked start button must be disabled
    const startBtn = page.getByTestId('consent-start-btn');
    await expect(startBtn).toBeDisabled();

    // Capture full 6-combo AC5 responsive matrix on Consent View (375/390/414 x 100%/150%)
    await captureFullResponsiveMatrix(page, 'consent', '01-consent');

    // Reject path leads to phone hotline exit and AI banner stays visible
    await page.getByTestId('consent-reject-btn').click();
    await expect(page.getByTestId('reject-exit-view')).toBeVisible();
    await assertAiBannerVisible(page);
    await expect(page.getByTestId('reject-call-hotline-link')).toHaveAttribute('href', /^tel:/);

    // Return to consent, check agreement, intercept POST /api/v1/agent/sessions to verify contract payload
    await page.getByTestId('reject-back-consent-btn').click();
    await expect(page.getByTestId('consent-view')).toBeVisible();

    const sessionReqPromise = page.waitForRequest(
      (req) => req.url().includes('/api/v1/agent/sessions') && req.method() === 'POST'
    );
    await page.getByTestId('consent-checkbox').check();
    await expect(startBtn).toBeEnabled();
    await startBtn.click();

    const req = await sessionReqPromise;
    const payload = req.postDataJSON();
    expect(payload.source_channel).toBe('poster_qr_01');
    expect(payload.consent_accepted).toBe(true);
    expect(payload.consent_version).toBe('v2026.1');
    expect(typeof payload.consent_at).toBe('string');
    expect(payload.consent_at.length).toBeGreaterThan(10);

    await expect(page.getByTestId('chat-view')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('AC1, AC3, AC5, AC6, AC4: Full 7-field chat -> policy QA -> 10s offline reconnect -> station booking -> reschedule/cancel -> privacy self-service & withdraw wipe', async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/?source_channel=qr_e2e_full');
    await page.getByTestId('consent-checkbox').check();
    await page.getByTestId('consent-start-btn').click();
    await expect(page.getByTestId('chat-view')).toBeVisible();
    await assertAiBannerVisible(page);

    // Voice input graceful fallback to text input when SpeechRecognition is unavailable
    await page.getByTestId('voice-input-btn').click();
    await expect(page.getByTestId('voice-fallback-notice')).toBeVisible();

    const sendChat = async (text: string) => {
      await page.getByTestId('chat-input').fill(text);
      await page.getByTestId('chat-send-btn').click();
    };

    // Policy QA with citation + disclaimer
    await sendChat('薪资怎么算？');
    await expect(page.getByTestId('policy-card')).toBeVisible();
    await expect(page.getByTestId('policy-citation')).toContainText('v2026.1');
    await expect(page.getByTestId('policy-disclaimer')).toContainText('免责声明');

    // Collect first 3 fields before offline test
    await sendChat('我叫王小骑');
    await expect(page.getByTestId('progress-text')).toContainText('1/7');
    await sendChat('13800138000');
    await expect(page.getByTestId('progress-text')).toContainText('2/7');
    await sendChat('1996-05');
    await expect(page.getByTestId('progress-text')).toContainText('3/7');

    // AC6: Real 10-second offline disconnect via browser network stack (no manual event dispatch)
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await page.getByTestId('chat-input').fill('晴岚区云杉街道');
    await page.waitForTimeout(10_200);

    // Reconnect after >10s -> browser fires real online event and session syncs intact
    await context.setOffline(false);
    await expect(page.getByTestId('reconnect-banner')).toBeVisible();
    await expect(page.getByTestId('progress-text')).toContainText('3/7');
    await expect(page.getByTestId('chat-input')).toHaveValue('晴岚区云杉街道');

    // Continue remaining 4 fields seamlessly after reconnect
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('progress-text')).toContainText('4/7');
    await sendChat('全职');
    await expect(page.getByTestId('progress-text')).toContainText('5/7');
    await sendChat('自带电动车');
    await expect(page.getByTestId('progress-text')).toContainText('6/7');
    await sendChat('3天内可到岗');
    await expect(page.getByTestId('progress-text')).toContainText('7/7');

    // Station recommendation cards visible
    await expect(page.getByTestId('station-list')).toBeVisible();
    await expect(page.getByTestId('station-card-st_demo_01')).toBeVisible();

    // Capture full 6-combo matrix on Chat + Policy + Station view
    await captureFullResponsiveMatrix(page, 'chat-complete', '02-chat');

    // Book first station slot -> Booking Result View
    await page.getByTestId('book-station-st_demo_01').click();
    await expect(page.getByTestId('booking-result-view')).toBeVisible();
    await assertAiBannerVisible(page);
    await expect(page.getByTestId('booking-status-badge')).toContainText('已预约');
    await expect(page.getByTestId('booking-call-virtual-btn')).toHaveAttribute('href', /^tel:/);
    await expect(page.getByTestId('arrival-notes-list')).toBeVisible();

    // Navigation toggle
    await page.getByTestId('booking-nav-btn').click();
    await expect(page.getByTestId('booking-nav-panel')).toBeVisible();

    // Capture full 6-combo matrix on Booking Result View
    await captureFullResponsiveMatrix(page, 'booking-result', '03-booking');

    // Reschedule slot
    const originalSlot = await page.getByTestId('booking-slot-start').textContent();
    await page.getByTestId('booking-reschedule-toggle-btn').click();
    await expect(page.getByTestId('reschedule-panel')).toBeVisible();
    const altSlotBtn = page
      .locator('[data-testid^="reschedule-slot-"]:not([disabled])')
      .first();
    await altSlotBtn.click();
    await expect(page.getByTestId('booking-slot-start')).not.toHaveText(originalSlot || '');

    // Cancel booking
    await page.getByTestId('booking-cancel-btn').click();
    await expect(page.getByTestId('booking-status-badge')).toContainText('已取消');

    // AC4: Open Privacy Self-Service Center
    await page.getByTestId('booking-open-privacy-btn').click();
    await expect(page.getByTestId('privacy-center-view')).toBeVisible();
    await assertAiBannerVisible(page);
    await expect(page.getByTestId('privacy-name')).toHaveText('王**');
    await expect(page.getByTestId('privacy-phone')).toHaveText('138****8000');

    // 2) Correct info
    await page.getByTestId('privacy-edit-btn').click();
    await page.getByTestId('privacy-edit-area-input').fill('晴岚区滨河路街道');
    await page.getByTestId('privacy-save-btn').click();
    await expect(page.getByTestId('privacy-area')).toHaveText('晴岚区滨河路街道');

    // 3) Download copy
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('privacy-download-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^rider-info-copy-.*\.json$/);
    await expect(page.getByTestId('privacy-export-preview')).toContainText('晴岚区滨河路街道');

    // Capture full 6-combo matrix on Privacy Center
    await captureFullResponsiveMatrix(page, 'privacy-center', '04-privacy');

    // 4) Contact human modal
    await page.getByTestId('privacy-contact-human-btn').click();
    await expect(page.getByTestId('handoff-modal')).toBeVisible();
    await expect(page.getByTestId('handoff-call-link')).toHaveAttribute('href', /^tel:/);
    await page.getByTestId('handoff-close-btn').click();

    // 5) AC4 withdraw failure resilience (offline & HTTP 500 MUST NOT lie or clear session) + real delete + old token invalidation
    const snapBefore = await page.evaluate(() => window.localStorage.getItem('rider_recruit_h5_session_v1'));
    expect(snapBefore).toBeTruthy();
    const oldToken = JSON.parse(snapBefore as string).session_token as string;
    expect(oldToken).toBeTruthy();

    await page.getByTestId('privacy-withdraw-btn').click();

    // 5a) Offline withdraw must block & keep session intact
    await context.setOffline(true);
    await page.getByTestId('privacy-withdraw-confirm-btn').click();
    await expect(page.getByTestId('privacy-withdraw-error')).toContainText('离线状态');
    expect(await page.evaluate(() => window.localStorage.length)).toBeGreaterThan(0);
    await context.setOffline(false);

    // 5b) Server HTTP 500, timeout, HTTP 200 {"deleted":"false"}, HTTP 202 {"deleted":true} MUST NOT clear session or claim success
    let withdrawAttempt = 0;
    await page.route('**/api/v1/privacy/withdraw', async (route) => {
      withdrawAttempt += 1;
      if (withdrawAttempt === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL_ERROR', message: 'simulated 500' }),
        });
      } else if (withdrawAttempt === 2) {
        await route.abort('timedout');
      } else if (withdrawAttempt === 3) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: 'false' }),
        });
      } else if (withdrawAttempt === 4) {
        await route.fulfill({
          status: 202,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: true }),
        });
      } else {
        await route.continue();
      }
    });
    // Attempt 1 -> HTTP 500
    await page.getByTestId('privacy-withdraw-retry-btn').click();
    await expect(page.getByTestId('privacy-withdraw-error')).toContainText('服务端撤回删除失败');
    expect(await page.evaluate(() => window.localStorage.length)).toBeGreaterThan(0);

    // Attempt 2 -> Network timeout
    await page.getByTestId('privacy-withdraw-retry-btn').click();
    await expect(page.getByTestId('privacy-withdraw-error')).toContainText('服务端撤回删除失败');
    expect(await page.evaluate(() => window.localStorage.length)).toBeGreaterThan(0);

    // Attempt 3 -> HTTP 200 with string "false" (must reject non-boolean deleted)
    await page.getByTestId('privacy-withdraw-retry-btn').click();
    await expect(page.getByTestId('privacy-withdraw-error')).toContainText('deleted !== true');
    await expect(page.getByTestId('consent-view')).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.length)).toBeGreaterThan(0);

    // Attempt 4 -> HTTP 202 Accepted (must require strict HTTP 200)
    await page.getByTestId('privacy-withdraw-retry-btn').click();
    await expect(page.getByTestId('privacy-withdraw-error')).toContainText('HTTP 202');
    await expect(page.getByTestId('consent-view')).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.length)).toBeGreaterThan(0);

    // Attempt 5 -> Real server withdraw succeeds (HTTP 200 & deleted===true) -> wipes localStorage/sessionStorage & invalidates old token
    await page.getByTestId('privacy-withdraw-retry-btn').click();
    await expect(page.getByTestId('consent-view')).toBeVisible();
    await expect(page.getByTestId('consent-notice')).toContainText('服务端已确认撤回授权并删除');

    const storageAfter = await page.evaluate(() => ({
      localLen: window.localStorage.length,
      sessionLen: window.sessionStorage.length,
    }));
    expect(storageAfter.localLen).toBe(0);
    expect(storageAfter.sessionLen).toBe(0);

    // Confirm old session_token is rejected by backend with 401 SESSION_INVALID
    const oldSessionResp = await page.request.get('/api/v1/privacy/me', {
      headers: { 'X-Session-Token': oldToken },
    });
    expect(oldSessionResp.status()).toBe(401);
    const oldSessionBody = await oldSessionResp.json();
    expect(oldSessionBody.code).toBe('SESSION_INVALID');

    expect(consoleErrors).toEqual([]);
  });
});
