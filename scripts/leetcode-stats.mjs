import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = "lokeshwarrrrr";
const ENDPOINT = "https://leetcode.com/graphql/";
const REQUEST_TIMEOUT_MS = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUERY = `query userStats($username: String!) {
  matchedUser(username: $username) {
    username
    profile { ranking userAvatar }
    submitStats {
      acSubmissionNum { difficulty count }
      totalSubmissionNum { difficulty submissions }
    }
    submissionCalendar
  }
}`;

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export function isValidSnapshot(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.username !== USERNAME) return false;

  if (value.totalSolved === null) {
    return (
      value.ranking === null &&
      value.generatedAt === null &&
      (value.activity === null || value.activity === undefined)
    );
  }

  if (!Number.isInteger(value.totalSolved) || value.totalSolved < 0) return false;
  if (
    value.ranking !== null &&
    (!Number.isInteger(value.ranking) || value.ranking <= 0)
  ) {
    return false;
  }
  if (typeof value.generatedAt !== "string") return false;

  const timestamp = Date.parse(value.generatedAt);
  if (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString() === value.generatedAt
  ) {
    if (
      value.avatarUrl !== undefined &&
      value.avatarUrl !== null &&
      !isValidAvatarUrl(value.avatarUrl)
    ) {
      return false;
    }
    return (
      value.activity === undefined ||
      value.activity === null ||
      isValidDailyActivity(value.activity, value.generatedAt)
    );
  }
  return false;
}

function isValidAvatarUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "assets.leetcode.com";
  } catch {
    return false;
  }
}

function isValidDailyActivity(activity, generatedAt) {
  if (!Array.isArray(activity) || activity.length !== 365) return false;
  let previousDay = null;

  for (const entry of activity) {
    if (
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      typeof entry.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
      !Number.isInteger(entry.count) ||
      entry.count < 0
    ) {
      return false;
    }

    const date = new Date(`${entry.date}T00:00:00.000Z`);
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== entry.date ||
      (previousDay !== null && date.getTime() - previousDay !== DAY_MS)
    ) {
      return false;
    }
    previousDay = date.getTime();
  }

  const expectedLastDay = generatedAt.slice(0, 10);
  const expectedFirstDay = new Date(
    new Date(`${expectedLastDay}T00:00:00.000Z`).getTime() - 364 * DAY_MS,
  )
    .toISOString()
    .slice(0, 10);
  return (
    activity[0].date === expectedFirstDay &&
    activity[activity.length - 1].date === expectedLastDay
  );
}

function buildDailyActivity(calendarValue, generatedAt) {
  if (typeof calendarValue !== "string") {
    throw new Error("LeetCode returned no submission calendar");
  }

  let calendar;
  try {
    calendar = JSON.parse(calendarValue);
  } catch (error) {
    throw new Error(`LeetCode returned an invalid submission calendar: ${errorMessage(error)}`);
  }
  if (!calendar || typeof calendar !== "object" || Array.isArray(calendar)) {
    throw new Error("LeetCode returned a malformed submission calendar");
  }

  const today = new Date(`${generatedAt.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const firstDay = new Date(today.getTime() - 364 * DAY_MS);
  const firstDate = firstDay.toISOString().slice(0, 10);
  const lastDate = today.toISOString().slice(0, 10);
  const countsByDate = new Map();

  for (const [timestampText, count] of Object.entries(calendar)) {
    const timestamp = Number(timestampText);
    if (
      !/^\d+$/.test(timestampText) ||
      !Number.isSafeInteger(timestamp) ||
      timestamp % 86_400 !== 0 ||
      !Number.isInteger(count) ||
      count < 0
    ) {
      throw new Error("LeetCode returned invalid submission calendar entries");
    }

    const parsedDate = new Date(timestamp * 1000);
    if (!Number.isFinite(parsedDate.getTime())) {
      throw new Error("LeetCode returned an out-of-range calendar date");
    }
    const date = parsedDate.toISOString().slice(0, 10);
    if (date >= firstDate && date <= lastDate) countsByDate.set(date, count);
  }

  return Array.from({ length: 365 }, (_, index) => {
    const date = new Date(firstDay.getTime() + index * DAY_MS)
      .toISOString()
      .slice(0, 10);
    return { date, count: countsByDate.get(date) ?? 0 };
  });
}

export async function fetchLeetCodeStats({
  fetchImpl = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
  now = () => new Date(),
} = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Referer: `https://leetcode.com/u/${USERNAME}/`,
        "User-Agent": "Mozilla/5.0 portfolio-stats-refresh",
      },
      body: JSON.stringify({ query: QUERY, variables: { username: USERNAME } }),
      signal,
    });
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`LeetCode request timed out after ${timeoutMs}ms`);
    }
    throw new Error(`LeetCode request failed: ${errorMessage(error)}`);
  }

  if (signal.aborted) {
    throw new Error(`LeetCode request timed out after ${timeoutMs}ms`);
  }
  if (!response.ok) throw new Error(`LeetCode returned HTTP ${response.status}`);

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`LeetCode request timed out after ${timeoutMs}ms`);
    }
    throw new Error(`LeetCode returned invalid JSON: ${errorMessage(error)}`);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("LeetCode returned an invalid response");
  }
  if (payload.errors != null && !Array.isArray(payload.errors)) {
    throw new Error("LeetCode returned malformed GraphQL errors");
  }
  if (payload.errors?.length) {
    const messages = payload.errors
      .map((entry) => entry?.message)
      .filter((message) => typeof message === "string");
    throw new Error(
      messages.length > 0
        ? `LeetCode GraphQL error: ${messages.join("; ")}`
        : "LeetCode returned GraphQL errors",
    );
  }

  const user = payload.data?.matchedUser;
  if (!user || typeof user !== "object" || Array.isArray(user)) {
    throw new Error("LeetCode profile data is unavailable");
  }
  if (typeof user.username !== "string" || user.username.toLowerCase() !== USERNAME) {
    throw new Error("LeetCode returned data for a different username");
  }

  const acceptedCounts = user.submitStats?.acSubmissionNum;
  if (!Array.isArray(acceptedCounts)) {
    throw new Error("LeetCode returned malformed problem statistics");
  }
  const solved = acceptedCounts.find(
    (entry) => entry && typeof entry === "object" && entry.difficulty === "All",
  )?.count;
  if (!Number.isInteger(solved) || solved < 0) {
    throw new Error("LeetCode returned an invalid solved count");
  }

  const allSubmissions = user.submitStats?.totalSubmissionNum?.find(
    (entry) => entry && typeof entry === "object" && entry.difficulty === "All",
  )?.submissions;
  if (!Number.isInteger(allSubmissions) || allSubmissions < 0) {
    throw new Error("LeetCode returned invalid total submission statistics");
  }

  const ranking = user.profile?.ranking;
  const generatedAt = now();
  const activity = buildDailyActivity(user.submissionCalendar, generatedAt);
  const activityTotal = activity.reduce((total, day) => total + day.count, 0);
  if (activityTotal > allSubmissions) {
    throw new Error("LeetCode calendar counts exceed total submission statistics");
  }
  if (solved > 0 && activityTotal === 0) {
    throw new Error("LeetCode returned an empty calendar for an active profile");
  }

  const snapshot = {
    username: USERNAME,
    totalSolved: solved,
    ranking: Number.isInteger(ranking) && ranking > 0 ? ranking : null,
    avatarUrl: isValidAvatarUrl(user.profile?.userAvatar)
      ? user.profile.userAvatar
      : null,
    generatedAt: generatedAt.toISOString(),
    activity,
  };
  if (!isValidSnapshot(snapshot)) {
    throw new Error("LeetCode statistics failed snapshot validation");
  }
  return snapshot;
}

async function writeSnapshot(outputPath, snapshot) {
  await mkdir(dirname(outputPath), { recursive: true });
  const temporaryPath = `${outputPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  await rename(temporaryPath, outputPath);
}

async function readSnapshot(outputPath) {
  try {
    const snapshot = JSON.parse(await readFile(outputPath, "utf8"));
    return isValidSnapshot(snapshot) ? snapshot : null;
  } catch {
    return null;
  }
}

export async function refreshLeetCodeSnapshot({
  outputPath,
  load = () => fetchLeetCodeStats(),
  warn = console.warn,
}) {
  try {
    const snapshot = await load();
    if (!isValidSnapshot(snapshot) || snapshot.totalSolved === null) {
      throw new Error("Generated LeetCode snapshot failed validation");
    }
    await writeSnapshot(outputPath, snapshot);
    return snapshot;
  } catch (error) {
    const previousSnapshot = await readSnapshot(outputPath);
    if (previousSnapshot) {
      warn?.(`LeetCode refresh failed; keeping the previous snapshot: ${errorMessage(error)}`);
      return previousSnapshot;
    }

    const unavailable = {
      username: USERNAME,
      totalSolved: null,
      ranking: null,
      avatarUrl: null,
      generatedAt: null,
      activity: null,
    };
    await writeSnapshot(outputPath, unavailable);
    warn?.(`LeetCode stats unavailable: ${errorMessage(error)}`);
    return unavailable;
  }
}

async function main() {
  const outputPath = resolve("src/data/leetcode-stats.json");
  const snapshot = await refreshLeetCodeSnapshot({ outputPath });
  if (snapshot.totalSolved !== null) {
    console.log(`LeetCode stats ready: ${snapshot.totalSolved} problems solved`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
