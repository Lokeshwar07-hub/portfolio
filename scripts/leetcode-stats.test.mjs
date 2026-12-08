import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  getActivityColor,
  normalizeSubmissionCount,
} from "../src/lib/leetcode-activity.mjs";
import {
  fetchLeetCodeStats,
  isValidSnapshot,
  refreshLeetCodeSnapshot,
} from "./leetcode-stats.mjs";

const USERNAME = "lokeshwarrrrr";
const generatedAt = "2026-12-08T07:12:26.951Z";
const firstActivityDate = "2025-12-09";
const dailyActivity = Array.from({ length: 365 }, (_, index) => ({
  date: new Date(
    Date.parse(`${firstActivityDate}T00:00:00.000Z`) + index * 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10),
  count: 0,
}));
dailyActivity[0].count = 1;
dailyActivity[364].count = 2;
const validSnapshot = {
  username: USERNAME,
  totalSolved: 103,
  ranking: 1_696_511,
  avatarUrl: "https://assets.leetcode.com/users/lokeshwarrrrr/avatar.png",
  generatedAt,
  activity: dailyActivity,
};

test("heatmap uses fixed submission-count intensity bands and safely parses string counts", () => {
  const zero = "#161b22";
  const darkGreen = "#0e4429";
  const mediumGreen = "#006d32";
  const brightGreen = "#26a641";
  const vividGreen = "#39d353";

  assert.equal(getActivityColor(0), zero);
  assert.equal(getActivityColor("0"), zero);
  assert.equal(getActivityColor(1), darkGreen);
  assert.equal(getActivityColor("2"), darkGreen);
  assert.equal(getActivityColor(3), mediumGreen);
  assert.equal(getActivityColor("5"), mediumGreen);
  assert.equal(getActivityColor(6), brightGreen);
  assert.equal(getActivityColor("9"), brightGreen);
  assert.equal(getActivityColor(10), vividGreen);
  assert.equal(getActivityColor("12"), vividGreen);
  assert.equal(normalizeSubmissionCount(" 4 "), 4);
  assert.equal(normalizeSubmissionCount(""), 0);
  assert.equal(normalizeSubmissionCount("not-a-count"), 0);
  assert.equal(normalizeSubmissionCount("1e2"), 0);
  assert.equal(normalizeSubmissionCount("0x10"), 0);
});

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function validPayload({
  username = USERNAME,
  ranking = 1_696_511,
  solved = 103,
  calendar = {
    [Date.parse("2025-12-09T00:00:00.000Z") / 1000]: 1,
    [Date.parse("2026-12-08T00:00:00.000Z") / 1000]: 2,
  },
  allSubmissions = 160,
} = {}) {
  return {
    data: {
      matchedUser: {
        username,
        profile: {
          ranking,
          userAvatar: "https://assets.leetcode.com/users/lokeshwarrrrr/avatar.png",
        },
        submitStats: {
          acSubmissionNum: [
            { difficulty: "Easy", count: 48 },
            { difficulty: "All", count: solved },
          ],
          totalSubmissionNum: [
            { difficulty: "All", submissions: allSubmissions },
          ],
        },
        submissionCalendar: JSON.stringify(calendar),
      },
    },
  };
}

async function withSnapshotPath(run) {
  const directory = await mkdtemp(join(tmpdir(), "leetcode-stats-test-"));
  try {
    await run(join(directory, "leetcode-stats.json"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("fetchLeetCodeStats requests and verifies the configured profile", async () => {
  let request;
  const snapshot = await fetchLeetCodeStats({
    fetchImpl: async (url, options) => {
      request = { url, options };
      return jsonResponse(validPayload());
    },
    now: () => new Date(generatedAt),
  });

  assert.equal(request.url, "https://leetcode.com/graphql/");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.signal instanceof AbortSignal, true);
  assert.equal(request.options.headers.Referer, `https://leetcode.com/u/${USERNAME}/`);
  assert.deepEqual(JSON.parse(request.options.body).variables, { username: USERNAME });
  const expected = {
    ...validSnapshot,
    activity: dailyActivity,
  };
  assert.deepEqual(snapshot, expected);
  assert.equal(snapshot.activity.length, 365);
  assert.equal(snapshot.activity[0].count, 1);
  assert.equal(snapshot.activity[364].count, 2);
});

test("fetchLeetCodeStats rejects malformed, incomplete, and failed responses", async (t) => {
  const cases = [
    ["invalid JSON", async () => new Response("{broken", { status: 200 }), /invalid JSON/],
    ["non-object JSON", async () => jsonResponse([]), /invalid response/],
    [
      "GraphQL errors even with partial data",
      async () => jsonResponse({ ...validPayload(), errors: [{ message: "partial data" }] }),
      /GraphQL error: partial data/,
    ],
    ["missing user", async () => jsonResponse({ data: { matchedUser: null } }), /profile data is unavailable/],
    [
      "wrong user",
      async () => jsonResponse(validPayload({ username: "someone-else" })),
      /different username/,
    ],
    [
      "malformed stats",
      async () => jsonResponse({ data: { matchedUser: { username: USERNAME, submitStats: { acSubmissionNum: {} } } } }),
      /malformed problem statistics/,
    ],
    ["negative solved count", async () => jsonResponse(validPayload({ solved: -1 })), /invalid solved count/],
    [
      "missing calendar",
      async () => {
        const payload = validPayload();
        delete payload.data.matchedUser.submissionCalendar;
        return jsonResponse(payload);
      },
      /no submission calendar/,
    ],
    ["invalid calendar JSON", async () => jsonResponse({ data: { matchedUser: { ...validPayload().data.matchedUser, submissionCalendar: "{bad" } } }), /invalid submission calendar/],
    ["invalid calendar entry", async () => jsonResponse(validPayload({ calendar: { "not-a-timestamp": 3 } })), /invalid submission calendar entries/],
    ["calendar exceeds total submissions", async () => jsonResponse(validPayload({ allSubmissions: 1 })), /calendar counts exceed total submission statistics/],
    ["HTTP error", async () => jsonResponse({}, 503), /HTTP 503/],
  ];

  for (const [name, makeResponse, error] of cases) {
    await t.test(name, async () => {
      await assert.rejects(fetchLeetCodeStats({ fetchImpl: makeResponse }), error);
    });
  }
});

test("fetchLeetCodeStats reports timeout and network failures", async (t) => {
  await t.test("timeout", async () => {
    const keepEventLoopAlive = setTimeout(() => {}, 100);
    try {
      await assert.rejects(
        fetchLeetCodeStats({
          timeoutMs: 10,
          fetchImpl: (_url, { signal }) => new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          }),
        }),
        /timed out after 10ms/,
      );
    } finally {
      clearTimeout(keepEventLoopAlive);
    }
  });
  await t.test("network failure", async () => {
    await assert.rejects(
      fetchLeetCodeStats({ fetchImpl: async () => { throw new Error("offline"); } }),
      /request failed: offline/,
    );
  });
});

test("isValidSnapshot validates username, values, timestamp, and unavailable snapshots", () => {
  assert.equal(isValidSnapshot(validSnapshot), true);
  assert.equal(
    isValidSnapshot({ username: USERNAME, totalSolved: null, ranking: null, generatedAt: null }),
    true,
  );
  const invalidSnapshots = [
    { ...validSnapshot, username: "other-user" },
    { ...validSnapshot, totalSolved: -1 },
    { ...validSnapshot, totalSolved: 1.5 },
    { ...validSnapshot, ranking: -1 },
    { ...validSnapshot, ranking: "1696511" },
    { ...validSnapshot, generatedAt: "not-a-date" },
    { ...validSnapshot, generatedAt: null },
    { ...validSnapshot, activity: dailyActivity.slice(1) },
    { ...validSnapshot, activity: dailyActivity.map((day, index) => index === 4 ? { ...day, count: -1 } : day) },
    { username: USERNAME, totalSolved: null, ranking: 1, generatedAt: null },
    null,
  ];
  for (const snapshot of invalidSnapshots) assert.equal(isValidSnapshot(snapshot), false);
});

test("refreshLeetCodeSnapshot preserves a valid previous snapshot on refresh failure", async () => {
  await withSnapshotPath(async (outputPath) => {
    const original = `${JSON.stringify(validSnapshot, null, 2)}\n`;
    await writeFile(outputPath, original);
    const warnings = [];
    const result = await refreshLeetCodeSnapshot({
      outputPath,
      load: async () => { throw new Error("offline"); },
      warn: (message) => warnings.push(message),
    });

    assert.deepEqual(result, validSnapshot);
    assert.equal(await readFile(outputPath, "utf8"), original);
    assert.match(warnings[0], /keeping the previous snapshot/);
  });
});

test("refreshLeetCodeSnapshot rejects invalid refresh data and keeps valid stored data", async () => {
  await withSnapshotPath(async (outputPath) => {
    await writeFile(outputPath, `${JSON.stringify(validSnapshot)}\n`);
    const result = await refreshLeetCodeSnapshot({
      outputPath,
      load: async () => ({ ...validSnapshot, totalSolved: -5 }),
      warn: () => {},
    });

    assert.deepEqual(result, validSnapshot);
    assert.deepEqual(JSON.parse(await readFile(outputPath, "utf8")), validSnapshot);
  });
});

test("refreshLeetCodeSnapshot writes an unavailable snapshot when no valid fallback exists", async () => {
  await withSnapshotPath(async (outputPath) => {
    await writeFile(outputPath, "{invalid json");
    const result = await refreshLeetCodeSnapshot({
      outputPath,
      load: async () => { throw new Error("offline"); },
      warn: () => {},
    });

    assert.deepEqual(result, {
      username: USERNAME,
      totalSolved: null,
      ranking: null,
      avatarUrl: null,
      generatedAt: null,
      activity: null,
    });
    assert.equal(isValidSnapshot(JSON.parse(await readFile(outputPath, "utf8"))), true);
  });
});
