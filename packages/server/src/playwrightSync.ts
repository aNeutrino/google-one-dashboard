import path from 'node:path';
import { chromium } from 'playwright';
import { db, RESOLVED_DATA_DIR, upsertQuotaMetric } from './db.js';

export function getProfileDir(memberId: string): string {
  return path.join(RESOLVED_DATA_DIR, 'browser-profiles', memberId);
}

/**
 * Launches a headed Chromium browser on the host desktop so the member can complete
 * Google SSO + Passkey/2FA once. Cookies persist in ./data/browser-profiles/<memberId>.
 */
export async function launchInteractiveWebLogin(memberId: string): Promise<{ message: string }> {
  const userDataDir = getProfileDir(memberId);
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 860 },
    args: ['--disable-blink-features=AutomationControlled']
  });

  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://gemini.google.com/usage', { waitUntil: 'domcontentloaded' });

  const creditsTab = await context.newPage();
  await creditsTab.goto('https://one.google.com/ai/credits', { waitUntil: 'domcontentloaded' });

  context.on('close', () => {
    db.prepare('UPDATE members SET web_session_synced_at = ? WHERE id = ?')
      .run(new Date().toISOString(), memberId);
  });

  return {
    message: 'Opened persistent Chromium login window. Sign into Google once, verify both tabs load, then close the browser window to lock in the session.'
  };
}

/**
 * Headless sync reusing the persistent profile cookies to parse percentages/credits
 * from gemini.google.com/usage and one.google.com/ai/credits.
 */
export async function syncWebQuotasHeadless(memberId: string): Promise<{ extracted: string[] }> {
  const userDataDir = getProfileDir(memberId);
  const extracted: string[] = [];

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    args: ['--disable-blink-features=AutomationControlled']
  });

  try {
    const page = await context.newPage();
    await page.goto('https://gemini.google.com/usage', { waitUntil: 'networkidle', timeout: 25_000 });
    const bodyText = await page.innerText('body');

    // Match percentage patterns on gemini.google.com/usage (e.g., Current usage 24%, Weekly usage 41%)
    const pctMatches = [...bodyText.matchAll(/(\d{1,3})\s*%/g)].map((m) => Number(m[1]));
    if (pctMatches.length >= 1) {
      upsertQuotaMetric({
        serviceId: 'gemini_web',
        memberId,
        metricKey: 'current_5h_pct',
        label: 'Current Usage (5h Refresh Window)',
        usedValue: Math.min(100, pctMatches[0]),
        limitValue: 100,
        unit: 'pct',
        source: 'playwright_session'
      });
      extracted.push(`Gemini 5h: ${pctMatches[0]}%`);
    }
    if (pctMatches.length >= 2) {
      upsertQuotaMetric({
        serviceId: 'gemini_web',
        memberId,
        metricKey: 'weekly_pct',
        label: 'Weekly Compute Cap (7d)',
        usedValue: Math.min(100, pctMatches[1]),
        limitValue: 100,
        unit: 'pct',
        source: 'playwright_session'
      });
      extracted.push(`Gemini weekly: ${pctMatches[1]}%`);
    }

    // Check Google One AI Credits page
    await page.goto('https://one.google.com/ai/credits', { waitUntil: 'networkidle', timeout: 25_000 });
    const creditsText = await page.innerText('body');
    const creditNumMatch = creditsText.match(/([\d,]{3,7})\s*(?:AI\s*)?credits/i);
    if (creditNumMatch) {
      const remaining = Number(creditNumMatch[1].replace(/,/g, ''));
      const totalPool = 10_000;
      upsertQuotaMetric({
        serviceId: 'google_flow_credits',
        memberId: null,
        metricKey: 'monthly_ai_credits',
        label: 'Shared Monthly AI / Flow Credits (Used)',
        usedValue: Math.max(0, totalPool - remaining),
        limitValue: totalPool,
        unit: 'credits',
        source: 'playwright_session'
      });
      extracted.push(`AI Credits remaining: ${remaining}`);
    }

    db.prepare('UPDATE members SET web_session_synced_at = ? WHERE id = ?')
      .run(new Date().toISOString(), memberId);
  } finally {
    await context.close();
  }

  return { extracted };
}
