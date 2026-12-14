// Music Box Theatre — do312.com/venues/music-box-theatre
// Do312's venue page (redesigned late 2026) embeds its event list as a JS data
// object in a <script> tag. Each event looks like:
//   {id:…,type:"event",…,title:"Minotaur",permalink:"/events/2026/12/10/minotaur-tickets",
//    …,begin_time:"2026-12-10T21:30:00",date_label:"Thu, Dec 10 | 3:30 pm",…}
// The permalink carries the event's date; date_label carries the local start time.
// One entry per screening, so repeated titles are merged into one row with several times.
import { fetchPage, cleanTime, validateShowings } from "./extract.js";
import type { VenueData, Showing } from "./types.js";

const EVENT_RE =
  /title:"((?:[^"\\]|\\.)*)",permalink:"\/events\/(\d{4})\/(\d{2})\/(\d{2})\/[^"]*"[\s\S]{0,600}?date_label:"([^"]*)"/g;

// "Thu, Dec 10 | 3:30 pm" → "3:30";  "Thu, Dec 10 | 7 pm" → "7:00"
function timeFromLabel(label: string): string {
  const m = label.split("|").pop()!.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return "";
  return cleanTime(`${m[1]}:${m[2] ?? "00"}`);
}

function unescapeJs(s: string): string {
  return s
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, "$1");
}

export async function scrapeMusicBox(date: Date): Promise<VenueData> {
  const html = await fetchPage("https://do312.com/venues/music-box-theatre");

  const y = String(date.getFullYear());
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");

  const byTitle = new Map<string, string[]>();
  let m: RegExpExecArray | null;
  while ((m = EVENT_RE.exec(html))) {
    const [, rawTitle, ey, em, ed, label] = m;
    if (ey !== y || em !== mo || ed !== d) continue;
    // Skip multi-day runs ("Dec 5 - Dec 24") — they aren't a single screening.
    if (/\s-\s/.test(label.split("|")[0])) continue;
    const title = unescapeJs(rawTitle).trim();
    const time = timeFromLabel(label);
    if (!title || !time) continue;
    const times = byTitle.get(title) ?? [];
    if (!times.includes(time)) times.push(time);
    byTitle.set(title, times);
  }

  const showings: Showing[] = [...byTitle].map(([title, times]) => {
    const tag = /\b(35mm|70mm|16mm)\b/i.exec(title)?.[1] ?? "";
    return { title: title.replace(/\s*\b(?:in\s+)?(35mm|70mm|16mm)\b/i, "").trim(), times, tag };
  });

  if (showings.length === 0) {
    console.warn(`  ⚠ Music Box: no events for ${y}-${mo}-${d} in page (${html.length} bytes)`);
  }
  const valid = validateShowings(showings, "Music Box");
  return { key: "music_box", status: valid ? "open" : "pending", showings: valid ?? [] };
}
