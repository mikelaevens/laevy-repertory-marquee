// The Vista — two sources, tried in order:
//  1. revivalhouses.com/theaters/vista-theater/ (Netlify, no Cloudflare — works from GitHub Actions)
//     Structure: li.Movie > cite (title) + p.Movie__time--date ("Thu, Dec 10") + time ("7:30 pm")
//     One <li> per screening, so repeated titles are merged.
//  2. The Vista's own Veezi ticketing page (behind Cloudflare, which often blocks GitHub's servers)
//     Structure: div.date > h3.date-title ("Thursday 10, December") + div.film
import * as cheerio from "cheerio";
import { fetchPage, cleanTime, validateShowings } from "./extract.js";
import type { VenueData, Showing } from "./types.js";

function splitTag(rawTitle: string): { title: string; tag: string } {
  const tag = /\b(35mm|70mm|16mm|Video Archives)\b/i.exec(rawTitle)?.[1] ?? "";
  const title = rawTitle
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s*\b(?:in\s+)?(35mm|70mm|16mm)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { title, tag };
}

async function fromRevivalHouses(date: Date): Promise<Showing[]> {
  const html = await fetchPage("https://www.revivalhouses.com/theaters/vista-theater/");
  const $ = cheerio.load(html);
  const monthShort = date.toLocaleString("en-US", { month: "short" }); // "Dec"
  const datePattern = new RegExp(`\\b${monthShort}\\w*\\.?\\s+${date.getDate()}$`, "i");

  const byTitle = new Map<string, Showing>();
  $("li.Movie").each((_, el) => {
    const dateText = $(el).find(".Movie__time--date").first().text().trim();
    if (!datePattern.test(dateText)) return;
    const { title, tag } = splitTag($(el).find("cite").first().text().trim());
    const time = cleanTime($(el).find("time").first().text().trim());
    if (!title || !/^\d{1,2}:\d{2}$/.test(time)) return;
    const s = byTitle.get(title) ?? { title, times: [], tag };
    if (!s.times.includes(time)) s.times.push(time);
    byTitle.set(title, s);
  });
  return [...byTitle.values()];
}

async function fromVeezi(date: Date): Promise<Showing[]> {
  const html = await fetchPage(
    "https://ticketing.uswest.veezi.com/sessions/?siteToken=20xhpa3yt2hhkwt4zjvfcwsaww",
    { browserFallback: true }
  );
  const $ = cheerio.load(html);
  const weekday = date.toLocaleString("en-US", { weekday: "long" });
  const headingPattern = new RegExp(`${weekday}\\s+${date.getDate()},`, "i");

  const showings: Showing[] = [];
  $("div.date").each((_, block) => {
    if (!headingPattern.test($(block).find(".date-title").first().text())) return;
    $(block).find("div.film").each((_, filmEl) => {
      const { title, tag } = splitTag($(filmEl).find("h3.title").text().trim());
      const times: string[] = [];
      $(filmEl).find(".date-container").each((_, dc) => {
        if (!headingPattern.test($(dc).find("h4.date").text())) return;
        $(dc).find(".session-times time").each((_, t) => {
          const cleaned = cleanTime($(t).text());
          if (/^\d{1,2}:\d{2}$/.test(cleaned)) times.push(cleaned);
        });
      });
      if (title && times.length) showings.push({ title, times, tag });
    });
  });
  return showings;
}

export async function scrapeVista(date: Date): Promise<VenueData> {
  for (const [name, source] of [["RevivalHouses", fromRevivalHouses], ["Veezi", fromVeezi]] as const) {
    try {
      const showings = await source(date);
      const valid = validateShowings(showings, `Vista (${name})`);
      if (valid) return { key: "vista", status: "open", showings: valid };
      console.warn(`  ⚠ Vista: ${name} had no listings for today`);
    } catch (err) {
      console.warn(`  ⚠ Vista: ${name} failed — ${err}`);
    }
  }
  return { key: "vista", status: "pending", showings: [] };
}
