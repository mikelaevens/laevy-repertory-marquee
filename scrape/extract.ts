import type { Showing } from "./types.js";

export const BAD_TITLE_WORDS = [
  "buy tickets", "more info", "membership", "newsletter", "sign up",
  "about", "schedule", "tickets", "trailers", "googleanalytics",
  "function(", "sold out", "click here", "learn more", "see all",
  "subscribe", "donate", "support", "gift card", "press", "login",
  "log in", "register", "home", "search", "menu", "nav",
];

export function isBadTitle(t: string): boolean {
  const lower = t.toLowerCase();
  return (
    !t ||
    t.length > 80 ||
    t.length < 2 ||
    BAD_TITLE_WORDS.some(w => lower.includes(w)) ||
    /^\d+$/.test(t) // pure numbers
  );
}

// Parse "7:30 pm" / "7:30pm" / "7:30" → "7:30"
export function cleanTime(raw: string): string {
  return raw.trim().replace(/\s*(am|pm)\s*/gi, "").trim();
}

// Validate and cap a showings list — rejects the whole batch if clearly bad
export function validateShowings(showings: Showing[], venueName: string): Showing[] | null {
  if (showings.length > 12) {
    console.warn(`  ⚠ ${venueName}: ${showings.length} entries (too many) — rejecting`);
    return null;
  }
  const clean = showings.filter(s => !isBadTitle(s.title) && s.times.length > 0);
  return clean.length > 0 ? clean : null;
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Cloudflare's "checking your browser" interstitial. (Note: normal Cloudflare pages also
// include a "challenge-platform" script, so that alone is NOT a sign of a block.)
function looksLikeChallenge(status: number, html: string): boolean {
  return (
    status === 403 || status === 429 || status === 503 ||
    /<title>\s*(Just a moment|Attention Required|Access denied|Checking your browser)/i.test(html) ||
    /cf-chl-|challenge-form|cf_chl_opt/i.test(html)
  );
}

export async function fetchPage(
  url: string,
  opts: { browserFallback?: boolean } = {}
): Promise<string> {
  let status = 0;
  let html = "";
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    status = res.status;
    html = await res.text();
  } catch (err) {
    if (!opts.browserFallback) throw err;
    console.warn(`  ⚠ fetch failed for ${url}: ${err}`);
  }

  const blocked = status === 0 || looksLikeChallenge(status, html);
  if (!blocked && status >= 200 && status < 300) return html;
  if (!opts.browserFallback) throw new Error(`HTTP ${status} from ${url}`);

  console.warn(`  ⚠ ${new URL(url).hostname}: HTTP ${status}${blocked ? " (looks like a bot block)" : ""} — retrying in headless Chrome`);
  return fetchWithBrowser(url);
}

// Loads the page in the Google Chrome that GitHub's ubuntu runners already have installed,
// waits out a Cloudflare challenge if one appears, and returns the final HTML.
async function fetchWithBrowser(url: string): Promise<string> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  try {
    const context = await browser.newContext({ userAgent: UA, locale: "en-US" });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    for (let i = 0; i < 15; i++) {
      const html = await page.content();
      if (!looksLikeChallenge(200, html)) return html;
      await page.waitForTimeout(2000);
    }
    throw new Error(`still blocked by Cloudflare after 30s at ${url}`);
  } finally {
    await browser.close();
  }
}
