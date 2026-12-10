// Keeps the streak card in README.md working: the standard demolab card, or our own when it is down.
// Runs from .github/workflows/pulse.yml. Node 20+, no dependencies.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { renderStreakCard } from "./streak-card.mjs";
import { THEMES } from "./themes.mjs";

const USER = process.env.GH_USER || "bytemel";
const TOKEN = process.env.GITHUB_TOKEN;
const README = new URL("../README.md", import.meta.url);

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

const { user } = await gql(
  `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        totalCommitContributions
        restrictedContributionsCount
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount weekday } }
        }
      }
    }
  }`,
  { login: USER },
);

const cal = user.contributionsCollection.contributionCalendar;
const days = cal.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount }));
const ASSETS = new URL("../assets/", import.meta.url);
await mkdir(ASSETS, { recursive: true });

// The streak card under Activity. Prefer the standard streak-stats card; when that service is down,
// fall back to our own card so the README never shows a broken image. Checked every run, switches both ways.
await writeFile(new URL("streak.svg", ASSETS), renderStreakCard(days, cal.totalContributions));
await writeFile(new URL("streak-light.svg", ASSETS), renderStreakCard(days, cal.totalContributions, THEMES.light));

const STREAK_START = "<!--STREAK:START-->";
const STREAK_END = "<!--STREAK:END-->";
const DEMOLAB = "https://streak-stats.demolab.com";
const DEMOLAB_DARK = `${DEMOLAB}?user=${USER}&background=0D1117&border=30363D&ring=00FF41&fire=00FF41&currStreakNum=00FF41&sideNums=E6EDF3&currStreakLabel=00FF41&sideLabels=8B949E&dates=8B949E`;
const DEMOLAB_LIGHT = `${DEMOLAB}?user=${USER}&background=F6F8FA&border=D0D7DE&ring=1A7F37&fire=1A7F37&currStreakNum=1A7F37&sideNums=1F2328&currStreakLabel=1A7F37&sideLabels=59636E&dates=59636E`;
const OWN = "https://raw.githubusercontent.com/bytemel/ByteMel/main/assets";

async function demolabUp() {
  // Two tries. The service answers errors with a 200 SVG too, so check the body for its error text.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(DEMOLAB_DARK, { signal: AbortSignal.timeout(20000) });
      const body = await res.text();
      if (res.ok && body.includes("<svg") && !/error|something went wrong|could not|not found/i.test(body)) return true;
    } catch {}
  }
  return false;
}

const useDemolab = await demolabUp();
const [dark, light] = useDemolab ? [DEMOLAB_DARK, DEMOLAB_LIGHT] : [`${OWN}/streak.svg`, `${OWN}/streak-light.svg`];
const streakBlock = [
  STREAK_START,
  `<p align="center">`,
  `  <picture>`,
  `    <source media="(prefers-color-scheme: dark)" srcset="${dark}"/>`,
  `    <source media="(prefers-color-scheme: light)" srcset="${light}"/>`,
  `    <img src="${dark}" alt="Contribution streak"/>`,
  `  </picture>`,
  `</p>`,
  STREAK_END,
].join("\n");
const streakPattern = new RegExp(`${STREAK_START}[\\s\\S]*?${STREAK_END}`);
const readmeNow = await readFile(README, "utf8");
if (streakPattern.test(readmeNow)) await writeFile(README, readmeNow.replace(streakPattern, streakBlock));
console.log(`streak card: ${useDemolab ? "streak-stats.demolab.com" : "own fallback"}`);
