// IFC Center (Greenwich Village): ifccenter.com homepage
// Structure: div.daily-schedule (one per day) > h3 ("Sun Dec 13") > ul > li
//   each li: .details > h3 a (title) + ul.times li a ("3:30 PM")
// The "active" block is today, but we match the date text to be safe.
import * as cheerio from "cheerio";
import { fetchPage, cleanTime, validateShowings } from "./extract.js";
import type { VenueData, Showing } from "./types.js";

// "7:35 PM" → minutes since midnight, for picking evening shows
function minutes(raw: string): number {
  const m = raw.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return 0;
  let h = parseInt(m[1], 10) % 12;
  if (/pm/i.test(m[3] ?? "")) h += 12;
  return h * 60 + parseInt(m[2], 10);
}

export async function scrapeIFC(date: Date): Promise<VenueData> {
  const html = await fetchPage("https://www.ifccenter.com/");
  const $ = cheerio.load(html);

  const monthShort = date.toLocaleString("en-US", { month: "short" }); // "Dec"
  const datePattern = new RegExp(`\\b${monthShort}\\s+${date.getDate()}\\b`, "i");

  let $day = $("div.daily-schedule").filter((_, el) => datePattern.test($(el).children("h3").first().text())).first();
  if (!$day.length) $day = $("div.daily-schedule.active").first();
  if (!$day.length) {
    console.warn("  ⚠ IFC Center: no daily-schedule block for today");
    return { key: "ifc", status: "pending", showings: [] };
  }

  const films: { title: string; raw: string[] }[] = [];
  $day.find(".details").each((_, el) => {
    const title = $(el).find("h3").first().text().replace(/\s*\(Open Captioning\)\s*/i, "").trim();
    const raw = $(el).find("ul.times li").map((_, t) => $(t).text().trim()).get()
      .filter(t => /\d{1,2}:\d{2}/.test(t));
    if (!title || !raw.length) return;
    const existing = films.find(f => f.title === title); // merge "(Open Captioning)" shows
    if (existing) existing.raw.push(...raw);
    else films.push({ title, raw });
  });

  // IFC often has 12+ films a day. Keep the board readable: films with an
  // evening show (6pm or later) first, capped at 8.
  const evening = (f: { raw: string[] }) => Math.max(...f.raw.map(minutes)) >= 18 * 60;
  const showings: Showing[] = films
    .sort((a, b) => Number(evening(b)) - Number(evening(a)))
    .slice(0, 8)
    .map(({ title, raw }) => ({
      title,
      times: [...new Set(raw.sort((a, b) => minutes(a) - minutes(b)).map(cleanTime))],
      tag: "",
    }));

  const valid = validateShowings(showings, "IFC Center");
  return { key: "ifc", status: valid ? "open" : "pending", showings: valid ?? [] };
}
