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

    // Capture AC5 responsive screenshots on Consent View (375, 390, 414 normal + 375 @ 150% font)
    await checkLayoutAndCapture(page, 'consent', 375, 812, 100, '01-consent-375w-100pct.png');
    await checkLayoutAndCapture(page, 'consent', 390, 844, 100, '02-consent-390w-100pct.png');
    await checkLayoutAndCapture(page, 'consent', 414, 896, 100, '03-consent-414w-100pct.png');
    await checkLayoutAndCapture(page, 'consent', 375, 812, 150, '04-consent-375w-150pct.png');

    // Reset font scale to 100%
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%';
    });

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

    // AC6: Real 10-second offline disconnect -> restore -> verify session & progress intact
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await page.getByTestId('chat-input').fill('晴岚区云杉街道');
    await page.waitForTimeout(10_200);

    // Reconnect after >10s
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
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

    // Capture Chat + Policy + Station view at 375w/390w/414w & 150% font scale
    await checkLayoutAndCapture(page, 'chat-complete', 375, 812, 100, '05-chat-375w-100pct.png');
    await checkLayoutAndCapture(page, 'chat-complete', 390, 844, 100, '06-chat-390w-100pct.png');
    await checkLayoutAndCapture(page, 'chat-complete', 414, 896, 100, '07-chat-414w-100pct.png');
    await checkLayoutAndCapture(page, 'chat-complete', 375, 812, 150, '08-chat-375w-150pct.png');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%';
    });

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

    // Capture Booking Result View at 375w & 150% font scale
    await checkLayoutAndCapture(page, 'booking-result', 375, 812, 100, '09-booking-375w-100pct.png');
    await checkLayoutAndCapture(page, 'booking-result', 414, 896, 150, '10-booking-414w-150pct.png');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%';
    });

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

    // Capture Privacy Center at 375w normal & 390w @ 150% font scale
    await checkLayoutAndCapture(page, 'privacy-center', 375, 812, 100, '11-privacy-375w-100pct.png');
    await checkLayoutAndCapture(page, 'privacy-center', 390, 844, 150, '12-privacy-390w-150pct.png');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '100%';
    });

    // 4) Contact human modal
    await page.getByTestId('privacy-contact-human-btn').click();
    await expect(page.getByTestId('handoff-modal')).toBeVisible();
    await expect(page.getByTestId('handoff-call-link')).toHaveAttribute('href', /^tel:/);
    await page.getByTestId('handoff-close-btn').click();

    // 5) Withdraw consent & delete -> MUST wipe localStorage & sessionStorage and return to Consent View
    const localKeysBefore = await page.evaluate(() => Object.keys(window.localStorage).length);
    expect(localKeysBefore).toBeGreaterThan(0);

    await page.getByTestId('privacy-withdraw-btn').click();
    await page.getByTestId('privacy-withdraw-confirm-btn').click();

    await expect(page.getByTestId('consent-view')).toBeVisible();
    await expect(page.getByTestId('consent-notice')).toContainText('已清空本机全部本地缓存与会话记录');

    const storageAfter = await page.evaluate(() => ({
      localLen: window.localStorage.length,
      sessionLen: window.sessionStorage.length,
    }));
    expect(storageAfter.localLen).toBe(0);
    expect(storageAfter.sessionLen).toBe(0);

    expect(consoleErrors).toEqual([]);
  });
});
