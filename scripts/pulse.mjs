// Rewrites the PULSE block in README.md with live GitHub numbers.
// Runs from .github/workflows/pulse.yml. Node 20+, no dependencies.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { renderSnakeGame } from "./snake-game.mjs";
import { checkSites, renderStatusBoard } from "./status-board.mjs";
import { renderStreakCard } from "./streak-card.mjs";
import { THEMES } from "./themes.mjs";

const USER = process.env.GH_USER || "bytemel";
const TOKEN = process.env.GITHUB_TOKEN;
const README = new URL("../README.md", import.meta.url);
const START = "<!--PULSE:START-->";
const END = "<!--PULSE:END-->";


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

function streaks(days) {
  // days: oldest first, [{ date, count }]. Today may still be at 0, so it does not break the streak.
  let current = 0;
  let i = days.length - 1;
  if (days[i] && days[i].count === 0) i--;
  for (; i >= 0 && days[i].count > 0; i--) current++;
  let longest = 0;
  let run = 0;
  for (const d of days) {
    run = d.count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { current, longest };
}

function row(label, value) {
  return `${label} ${".".repeat(Math.max(2, 26 - label.length))} ${value}`;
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
const { current, longest } = streaks(days);
const week = days.slice(-7).reduce((sum, d) => sum + d.count, 0);
const busiest = days.reduce((a, b) => (b.count > a.count ? b : a), days[0]);

const lines = [
  row("contributions, last year", cal.totalContributions.toLocaleString("en-US")),
  row("this week", week),
  row("current streak", `${current} day${current === 1 ? "" : "s"}`),
  row("longest streak", `${longest} days`),
  row("best day", `${busiest.count} on ${busiest.date}`),
];

const block = [
  START,
  "```text",
  ...lines,
  "```",
  END,
].join("\n");

const readme = await readFile(README, "utf8");
const pattern = new RegExp(`${START}[\\s\\S]*?${END}`);
if (!pattern.test(readme)) throw new Error("PULSE markers missing from README.md");
await writeFile(README, readme.replace(pattern, block));
console.log(block);

// The self-playing snake under ./activity, and the board for the playable game it links to.
const ASSETS = new URL("../assets/", import.meta.url);
const DOCS = new URL("../docs/", import.meta.url);
await mkdir(ASSETS, { recursive: true });
await mkdir(DOCS, { recursive: true });
const weeksForGame = cal.weeks.map((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, weekday: d.weekday })));
const demo = renderSnakeGame(weeksForGame, { user: USER, total: cal.totalContributions });
await writeFile(new URL("snake-game.svg", ASSETS), demo.svg);
await writeFile(new URL("snake-game-light.svg", ASSETS), renderSnakeGame(weeksForGame, { user: USER, total: cal.totalContributions, theme: THEMES.light }).svg);
await writeFile(new URL("contributions.json", DOCS), JSON.stringify({
  user: USER,
  total: cal.totalContributions,
  bot: { score: demo.score, outcome: demo.outcome },
  weeks: weeksForGame.map((days) => days.map((d) => [d.date, d.count, d.weekday])),
}));

// The streak card under ./activity. Prefer the standard streak-stats card; when that service is down,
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

// The uptime board under Selected work.
const sites = await checkSites();
await writeFile(new URL("status-board.svg", ASSETS), renderStatusBoard(sites));
await writeFile(new URL("status-board-light.svg", ASSETS), renderStatusBoard(sites, THEMES.light));
