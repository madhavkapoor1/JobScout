import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { buildTitleQuery, searchTheJobsApi, thejobsapi, toRawJob, windowFor, type Deps } from "./thejobsapi.ts";
import { finalize } from "../normalize.ts";
import { passesFilters, scoreJob } from "../rank.ts";
import type { AppConfig } from "../types.ts";

const KEY = "test-key";
const mockedWarnings = mock.method(console, "warn", () => {}); // keep the source's log lines out of the test output

function cfg(search: Partial<AppConfig["search"]> = {}, maxJobs?: number): AppConfig {
  return {
    profile: { name: "x", email: "x@x.com", summary: "", skills: [], experience: [], education: [] },
    search: { keywords: ["paralegal", "legal assistant"], regions: ["canada"], locations: [], remoteOnly: false, minScore: 0, ...search },
    sources: { thejobsapi: { enabled: true, maxJobs } },
  };
}

function apiJob(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    title: `Paralegal ${id}`,
    organization: "Maple Harbour Legal",
    url: `https://careers.example.com/jobs/${id}`,
    apply_url: null,
    posted_at: new Date(Date.now() - 86_400_000).toISOString(),
    locations: [{ label: "Regina, SK", city: "Regina", province: "SK" }],
    remote: false,
    employment_types: ["FULL_TIME"],
    salary: { min: 60000, max: 70000, currency: "CAD", period: "YEAR" },
    description_text: "Draft and review documents.",
    ...over,
  };
}

const page = (jobs: unknown[], next_cursor: string | null = null) => Response.json({ jobs, next_cursor });
const problem = (status: number, body: object = {}, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers });

/** A scripted API: answers the queued responses in order and records each call. */
function stub(steps: (Response | Error)[]) {
  const calls: { params: URLSearchParams; auth: string; href: string }[] = [];
  const sleeps: number[] = [];
  const deps: Deps = {
    fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push({ params: url.searchParams, auth: (init?.headers as Record<string, string>).Authorization, href: url.href });
      const step = steps.shift() ?? page([]);
      if (step instanceof Error) throw step;
      return step;
    },
    sleep: async (ms) => void sleeps.push(ms),
  };
  return { deps, calls, sleeps };
}

test("thejobsapi: off unless ticked and a key is set", () => {
  const before = process.env.THEJOBSAPI_KEY;
  delete process.env.THEJOBSAPI_KEY;
  assert.equal(thejobsapi.isEnabled(cfg()), false, "ticked, no key");
  process.env.THEJOBSAPI_KEY = KEY;
  assert.equal(thejobsapi.isEnabled({ ...cfg(), sources: {} }), false, "a key alone never turns it on");
  assert.equal(thejobsapi.isEnabled(cfg()), true);
  if (before === undefined) delete process.env.THEJOBSAPI_KEY;
  else process.env.THEJOBSAPI_KEY = before;
});

test("buildTitleQuery / windowFor", () => {
  assert.equal(buildTitleQuery(["paralegal", ' legal "assistant" ', ""]), '"paralegal" OR "legal assistant"');
  const long = buildTitleQuery(Array.from({ length: 400 }, (_, i) => `keyword number ${i}`));
  assert.ok(long.length <= 2000 && long.endsWith('"'), "trimmed to the limit on a phrase boundary");
  assert.deepEqual([0, 1, 7, 14, 90].map(windowFor), [undefined, "24h", "7d", "30d", "6m"]);
});

test("toRawJob: maps a record, names the country, follows the searched city", () => {
  const j = toRawJob(apiJob(7), "CA")!;
  assert.equal(j.sourceId, "7");
  assert.equal(j.employmentType, "full-time");
  assert.equal(j.company, "Maple Harbour Legal");
  assert.equal(j.location, "Regina, SK, Canada");
  assert.deepEqual(j.salary, { min: 60000, max: 70000, currency: "CAD", period: "year" });

  const locations = [{ label: "Leeds, England" }, { label: "Manchester, England" }];
  assert.equal(toRawJob(apiJob(1, { locations }), "GB", "Manchester")!.location, "Manchester, England, United Kingdom");
  assert.equal(toRawJob(apiJob(1, { locations: [{ label: "Toronto, ON, Canada" }] }), "CA")!.location, "Toronto, ON, Canada");
  assert.equal(toRawJob(apiJob(1, { locations: null }), "DE")!.location, "Germany");
  assert.equal(toRawJob(apiJob(1, { apply_url: "https://apply.example.com/1" }), "CA")!.url, "https://apply.example.com/1");
});

test("toRawJob: weekly pay keeps its period, unusable records are rejected", () => {
  const weekly = { min: 900, max: 1100, currency: "GBP", period: "WEEK" };
  assert.deepEqual(toRawJob(apiJob(1, { salary: weekly }), "GB")!.salary, { ...weekly, period: "week" });
  const ceiling = toRawJob(apiJob(1, { salary: { ...weekly, min: 0 } }), "GB")!.salary;
  assert.deepEqual(ceiling, { ...weekly, min: undefined, period: "week" });
  assert.equal(toRawJob(apiJob(1, { salary: null }), "GB")!.salary, undefined);
  for (const bad of [null, "job", apiJob(1, { title: " " }), apiJob(1, { url: null }), apiJob(1, { url: "javascript:x" })]) {
    assert.equal(toRawJob(bad, "US"), undefined);
  }
});

test("search: sends the filters, with the key only in the header", async () => {
  const { deps, calls } = stub([page([apiJob(1)])]);
  const config = cfg({ regions: ["uk", "india"], locations: ["Manchester"], remoteOnly: true, maxAgeDays: 7 });
  assert.equal((await searchTheJobsApi(config, KEY, deps)).length, 1);
  assert.equal(calls.length, 1, "India is not covered, so only the UK is searched");
  assert.deepEqual(Object.fromEntries(calls[0].params), {
    country: "GB",
    title: '"paralegal" OR "legal assistant"',
    description: "text",
    city: "Manchester",
    remote: "true",
    window: "7d",
    limit: "50",
  });
  assert.equal(calls[0].auth, `Bearer ${KEY}`);
  assert.ok(!calls[0].href.includes(KEY));
});

test("search: no covered country selected -> no request", async () => {
  const { deps, calls } = stub([]);
  assert.deepEqual(await searchTheJobsApi(cfg({ regions: ["india", "global"] }), KEY, deps), []);
  assert.equal(calls.length, 0);
});

test("search: follows the cursor past short and empty pages, de-dupes, stops at the cap", async () => {
  const a = stub([page([apiJob(1)], "c1"), page([], "c2"), page([apiJob(1), apiJob(2)])]);
  assert.deepEqual((await searchTheJobsApi(cfg(), KEY, a.deps)).map((j) => j.sourceId), ["1", "2"]);
  assert.deepEqual(a.calls.map((c) => c.params.get("cursor")), [null, "c1", "c2"]);

  // A cursor that never ends is cut off after four requests per country.
  const b = stub(Array.from({ length: 9 }, () => page([], "again")));
  await searchTheJobsApi(cfg(), KEY, b.deps);
  assert.equal(b.calls.length, 4);

  // The cap is shared between countries; unusable records still count against it.
  const c = stub([page([apiJob(1), null, "x"], "c1"), page([apiJob(2)])]);
  await searchTheJobsApi(cfg({ regions: ["canada", "us"] }, 6), KEY, c.deps);
  assert.deepEqual(c.calls.map((x) => [x.params.get("country"), x.params.get("limit")]), [["CA", "3"], ["US", "3"]]);
});

test("search: a bad key, an ended trial or a used-up allowance stops the run without retrying", async () => {
  for (const res of [problem(401), problem(402), problem(429, { quota_exceeded: "job" }, { "retry-after": "1" })]) {
    const { deps, calls, sleeps } = stub([res]);
    assert.deepEqual(await searchTheJobsApi(cfg({ regions: ["canada", "us"] }), KEY, deps), []);
    assert.equal(calls.length, 1);
    assert.deepEqual(sleeps, []);
  }
});

test("search: a country outside the plan is skipped, the others still run", async () => {
  const { deps, calls } = stub([problem(403, { detail: "Your plan does not include US jobs." }), page([apiJob(5)])]);
  const jobs = await searchTheJobsApi(cfg({ regions: ["us", "canada"] }), KEY, deps);
  assert.deepEqual(jobs.map((j) => j.sourceId), ["5"]);
  assert.equal(calls.length, 2);
});

test("search: rate limits wait for Retry-After; 5xx and network errors back off", async () => {
  const a = stub([problem(429, {}, { "retry-after": "2" }), page([apiJob(1)])]);
  assert.equal((await searchTheJobsApi(cfg(), KEY, a.deps)).length, 1);
  assert.deepEqual(a.sleeps, [2000]);

  // No Retry-After header must not mean "retry immediately".
  const b = stub([problem(429), problem(429), problem(429)]);
  assert.deepEqual(await searchTheJobsApi(cfg(), KEY, b.deps), []);
  assert.deepEqual(b.sleeps, [1000, 1000]);

  const c = stub([problem(429, {}, { "retry-after": "600" })]);
  await searchTheJobsApi(cfg(), KEY, c.deps);
  assert.deepEqual(c.sleeps, [], "a long wait is not sat through");

  const d = stub([problem(503), new TypeError("fetch failed"), page([apiJob(1)])]);
  assert.equal((await searchTheJobsApi(cfg(), KEY, d.deps)).length, 1);
  assert.deepEqual(d.sleeps, [500, 1000]);
});

test("search: HTTP dates respect the wait limit", async (t) => {
  t.mock.method(Date, "now", () => Date.UTC(2026, 0, 1));
  for (const seconds of [4, 60]) {
    const date = new Date(Date.now() + seconds * 1000).toUTCString();
    const { deps, sleeps } = stub([problem(429, {}, { "retry-after": date }), page([apiJob(1)])]);
    const jobs = await searchTheJobsApi(cfg(), KEY, deps);
    assert.deepEqual(sleeps, seconds === 4 ? [4000] : []);
    assert.equal(jobs.length, seconds === 4 ? 1 : 0);
  }
});

test("search: bad data on one row and errors on the next page cannot leak the key or lose good rows", async () => {
  const key = "private-test-value";
  const bad = apiJob(2, { locations: [{ label: 1 }], organization: {} });
  const { deps } = stub([page([bad, apiJob(1)], "next"), problem(400, { detail: "Invalid " + key })]);
  const jobs = await searchTheJobsApi(cfg(), key, deps);
  assert.ok(jobs.some((j) => j.sourceId === "1"));
  assert.ok(!JSON.stringify(mockedWarnings.mock.calls.at(-1)?.arguments).includes(key));
});

test("search: a bad budget falls back to 100 and small limits are honored", async () => {
  for (const [max, expected] of [[0, 100], [-1, 100], [25, 25]]) {
    const { deps, calls } = stub([page(Array(50).fill(null), "next"), page([])]);
    await searchTheJobsApi(cfg({}, max), KEY, deps);
    assert.equal(calls.reduce((n, c) => n + Number(c.params.get("limit")), 0), expected);
  }
});

test("search: keeps what it already fetched when a later page fails", async () => {
  const { deps } = stub([page([apiJob(1)], "c1"), problem(504), problem(504), new Response("<html>", { status: 200 })]);
  assert.deepEqual((await searchTheJobsApi(cfg(), KEY, deps)).map((j) => j.sourceId), ["1"]);
});

test("search: results survive the pipeline's own filters", async () => {
  // "Regina, SK" matches none of Canada's region terms; the added country name does.
  const { deps } = stub([page([apiJob(1), apiJob(2, { title: "Staff Accountant" })])]);
  const config = cfg({ maxAgeDays: 14 });
  const raw = await searchTheJobsApi(config, KEY, deps);
  const kept = raw.map((r) => scoreJob(finalize(r, new Date().toISOString()), config)).filter((j) => passesFilters(j, config));
  assert.deepEqual(kept.map((j) => j.title), ["Paralegal 1"]);
});

test("US sample paginates without sending a saved key or paid filters", async () => {
  const config = cfg({ regions: ["us", "canada"], keywords: ["Driver"], remoteOnly: true, maxAgeDays: 7 });
  config.sources.thejobsapi = { enabled: true, mode: "sample" };
  const driver = (id: number) => apiJob(id, { title: "Delivery driver", remote: true, locations: [] });
  const { calls, deps } = stub([page([driver(1)], "more"), page([driver(1), driver(2)], "more")]);
  assert.equal(thejobsapi.isEnabled(config), true);
  assert.equal((await searchTheJobsApi(config, KEY, deps)).length, 2);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.auth, undefined);
    assert.equal(new URL(call.href).pathname, "/v1/demo/jobs");
    assert.equal(call.params.get("title"), "driver");
    assert.equal(call.params.get("remote"), "true");
    assert.equal(call.params.has("country") || call.params.has("window"), false);
  }
  assert.equal(calls[1].params.get("cursor"), "more");
});

test("sample matches multiple titles and city locally, and respects sample size", async () => {
  const config = cfg({ regions: ["us"], locations: ["Austin"] });
  config.sources.thejobsapi = { enabled: true, mode: "sample" };
  const jobs = ["Legal Assistant", "Driver", "Paralegal"].map((title, i) =>
    apiJob(i, { title, locations: [{ city: i === 2 ? "Austinburg" : "Austin", state: "TX" }] }));
  const { calls, deps } = stub([Response.json({ sample: { size: 3 }, jobs, next_cursor: "extra" })]);
  assert.deepEqual((await searchTheJobsApi(config, "", deps)).map((j) => j.title), ["Legal Assistant"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.has("title") || calls[0].params.has("city"), false);
});

test("sample requires US selection and never falls back to a saved key", async () => {
  const config = cfg();
  config.sources.thejobsapi = { enabled: true, mode: "sample" };
  const { calls, deps } = stub([problem(403, {})]);
  assert.deepEqual(await searchTheJobsApi(config, KEY, deps), []);
  assert.equal(calls.length, 0);
  config.search.regions = ["us"];
  assert.deepEqual(await searchTheJobsApi(config, KEY, deps), []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].auth, undefined);
});
