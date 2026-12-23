import { env } from "../config.ts";
import { narrowCity } from "../locations.ts";
import { theJobsApiCountries } from "../regions.ts";
import type { AppConfig, JobSource, RawJob, Salary } from "../types.ts";

interface ApiLocation {
  label?: string;
  city?: string;
  state?: string;
  province?: string;
  region?: string;
}

interface ApiJob {
  id?: number | string;
  title?: string;
  organization?: string;
  url?: string;
  apply_url?: string | null;
  posted_at?: string | null;
  first_seen_at?: string;
  locations?: ApiLocation[];
  remote?: boolean;
  employment_types?: string[];
  salary?: { min?: number | null; max?: number | null; currency?: string; period?: string } | null;
  description_text?: string;
}

interface ApiPage {
  jobs: unknown[];
  next_cursor: string | null;
}

/** Injectable so the tests run offline and without real waits. */
export interface Deps {
  fetch: typeof globalThis.fetch;
  sleep: (ms: number) => Promise<void>;
}

const COUNTRY_NAMES: Record<string, string> = {
  US: "United States",
  CA: "Canada",
  GB: "United Kingdom",
  AU: "Australia",
  DE: "Germany",
};

// Salary.period has no weekly value, so weekly pay is left out rather than mislabelled.
const PERIODS: Record<string, Salary["period"]> = { HOUR: "hour", DAY: "day", MONTH: "month", YEAR: "year" };

// Every job returned counts against the user's plan, so cap what one run can fetch.
const DEFAULT_MAX_JOBS = 100;
const PAGE_SIZE = 50;
const MAX_PAGES = 4; // per country
const RETRIES = 2;
const MAX_WAIT_MS = 10_000;

/** A failure that would repeat for every country (bad key, trial over, allowance used up). */
class AccountError extends Error {}

/** `title` query: the keywords as exact phrases, OR'd (the API takes up to 2,000 characters). */
export function buildTitleQuery(keywords: string[]): string {
  let query = "";
  for (const raw of keywords) {
    const phrase = raw.replace(/"/g, " ").replace(/\s+/g, " ").trim();
    if (!phrase) continue;
    const next = query ? `${query} OR "${phrase}"` : `"${phrase}"`;
    if (next.length > 2000) break;
    query = next;
  }
  return query;
}

/** `window` filter value derived from the freshness setting (undefined = no limit). */
export function windowFor(maxAgeDays: number | undefined): string | undefined {
  if (!maxAgeDays || maxAgeDays <= 0) return undefined;
  if (maxAgeDays <= 1) return "24h";
  if (maxAgeDays <= 7) return "7d";
  if (maxAgeDays <= 30) return "30d";
  return "6m";
}

function locationOf(job: ApiJob, country: string, city: string): string {
  const places = (Array.isArray(job.locations) ? job.locations : [])
    .filter((l) => l && typeof l === "object")
    .map((l) => l.label || [l.city, l.state ?? l.province ?? l.region].filter(Boolean).join(", "))
    .filter((p) => typeof p === "string" && p.trim());
  // A job can list several places; prefer the one the user is searching in.
  const place = places.find((p) => city && p.toLowerCase().includes(city.toLowerCase())) ?? places[0];
  const name = COUNTRY_NAMES[country] ?? "";
  if (!place) return name;
  // "Regina, SK" alone fails the region match in rank.ts, so name the country.
  return place.toLowerCase().includes(name.toLowerCase()) ? place : `${place}, ${name}`;
}

/** Map one API record to a RawJob. Exported for unit testing (no network). */
export function toRawJob(record: unknown, country: string, city = ""): RawJob | undefined {
  if (!record || typeof record !== "object") return undefined;
  const j = record as ApiJob;
  const url = [j.apply_url, j.url].find((u) => typeof u === "string" && /^https?:\/\//i.test(u) && URL.canParse(u));
  if (typeof j.title !== "string" || !j.title.trim() || !url) {
    return undefined;
  }
  const period = PERIODS[j.salary?.period ?? ""];
  const min = j.salary?.min ?? undefined;
  const max = j.salary?.max ?? undefined;
  return {
    source: "thejobsapi",
    sourceId: j.id != null ? String(j.id) : undefined,
    title: j.title,
    company: typeof j.organization === "string" && j.organization.trim() || "Unknown",
    location: locationOf(j, country, city),
    url,
    description: typeof j.description_text === "string" ? j.description_text : "",
    employmentType: Array.isArray(j.employment_types) ? j.employment_types.filter((t) => typeof t === "string").join(", ").toLowerCase().replace(/_/g, "-") || undefined : undefined,
    salary: period && (min != null || max != null) ? { min, max, currency: j.salary?.currency, period } : undefined,
    remote: typeof j.remote === "boolean" ? j.remote : undefined,
    postedAt: j.posted_at || j.first_seen_at || undefined,
  };
}

// Not fetchJson: we need the status, the problem+json body and Retry-After,
// and a 429 for a used-up allowance must not be retried.
async function getPage(url: string, key: string, deps: Deps): Promise<ApiPage> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= RETRIES;
    let res: Response;
    try {
      res = await deps.fetch(url, {
        signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      });
    } catch (err) {
      if (last) throw new Error(err instanceof Error && err.name === "TimeoutError" ? "request timed out" : "network error");
      await deps.sleep(500 * 2 ** attempt);
      continue;
    }

    const body = (await res.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (res.ok) {
      if (!Array.isArray(body?.jobs)) throw new Error(body ? "response contains no jobs list" : "response is not JSON");
      return { jobs: body.jobs, next_cursor: body.next_cursor ? String(body.next_cursor) : null };
    }

    const detail = typeof body?.detail === "string" ? body.detail.replaceAll(key, "[key]").slice(0, 200) : res.status === 429 ? "rate limited" : `HTTP ${res.status}`;
    // No header must not read as "retry now" (Number(null) is 0).
    const header = res.headers.get("retry-after")?.trim();
    let wait: number | undefined;
    if (header && /^\d+$/.test(header)) wait = Number(header) * 1000;
    else if (header && Number.isFinite(Date.parse(header))) wait = Math.max(0, Date.parse(header) - Date.now());

    if (res.status === 401) {
      throw new AccountError("the API key was rejected. Check THEJOBSAPI_KEY (https://thejobsapi.com/dashboard/keys)");
    }
    if (res.status === 402) {
      throw new AccountError("free trial has ended. Pick a plan at https://thejobsapi.com/pricing");
    }
    if (res.status === 403) throw new Error(`${detail} (plans: https://thejobsapi.com/pricing)`);
    if (res.status === 429 && body?.quota_exceeded) {
      throw new AccountError(`${body.quota_exceeded} allowance is used up. See https://thejobsapi.com/pricing`);
    }
    const retryable = [429, 502, 503, 504].includes(res.status);
    const delay = wait ?? (res.status === 429 ? 1000 : 500 * 2 ** attempt);
    if (!retryable || last || !(delay <= MAX_WAIT_MS)) throw new Error(detail);
    await deps.sleep(delay);
  }
}

/** Search each selected country the API covers, within the run's job cap. Never throws. */
export async function searchTheJobsApi(
  config: AppConfig,
  key: string,
  deps: Deps = { fetch: (u, i) => fetch(u, i), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
): Promise<RawJob[]> {
  const out: RawJob[] = [];
  key = key.trim();
  if (!key || /\s/.test(key)) {
    console.warn("  [thejobsapi] Check THEJOBSAPI_KEY for missing values or whitespace");
    return out;
  }
  // Titles only: passesFilters drops any job whose title has no keyword, and
  // those would still be billed.
  const title = buildTitleQuery(config.search.keywords);
  const countries = theJobsApiCountries(config.search.regions);
  if (!title) return out;
  if (!countries.length) {
    // No default country (unlike Adzuna): don't spend a paid plan on a guess.
    console.warn("  [thejobsapi]: skipped — select the US, Canada, UK, Australia or Germany under Countries / regions");
    return out;
  }

  const city = narrowCity(config.search.locations);
  const since = windowFor(config.search.maxAgeDays);
  const maxJobs = Number(config.sources.thejobsapi?.maxJobs);
  let budget = maxJobs >= 1 ? Math.min(Math.floor(maxJobs), 1000) : DEFAULT_MAX_JOBS;
  const seen = new Set<string>();

  // One country at a time: the API's rate limit asks for a single worker.
  for (const [i, country] of countries.entries()) {
    let share = Math.ceil(budget / (countries.length - i));
    let cursor: string | null = null;
    try {
      for (let page = 0; page < MAX_PAGES && share > 0; page++) {
        const params = new URLSearchParams({ country, title, description: "text" });
        if (city) params.set("city", city);
        if (config.search.remoteOnly) params.set("remote", "true");
        if (since) params.set("window", since);
        params.set("limit", String(Math.min(share, PAGE_SIZE)));
        if (cursor) params.set("cursor", cursor);

        const data = await getPage(`https://api.thejobsapi.com/v1/jobs?${params}`, key, deps);
        budget -= data.jobs.length;
        share -= data.jobs.length;
        for (const record of data.jobs) {
          const job = toRawJob(record, country, city);
          const id = job?.sourceId ?? job?.url;
          if (!job || !id || seen.has(id)) continue;
          seen.add(id);
          out.push(job);
        }
        // A short or empty page isn't the end — only a null cursor is.
        cursor = data.next_cursor;
        if (!cursor) break;
      }
    } catch (err) {
      console.warn(`  [thejobsapi] ${country}: ${(err as Error).message.replaceAll(key, "[key]")}`);
      if (err instanceof AccountError) break;
    }
    if (budget <= 0) break;
  }
  return out;
}

/**
 * The Jobs API (https://thejobsapi.com) — postings from employers' own career
 * sites and ATS boards in the US, Canada, UK, Australia and Germany, with full
 * descriptions. Paid, with a 14-day free trial: needs THEJOBSAPI_KEY
 * (https://thejobsapi.com/sign-up). API docs: https://thejobsapi.com/docs/jobs
 */
export const thejobsapi: JobSource = {
  name: "thejobsapi",
  isEnabled: (c) => c.sources.thejobsapi?.enabled === true && !!env("THEJOBSAPI_KEY"),
  fetch: (config) => searchTheJobsApi(config, env("THEJOBSAPI_KEY")!),
};
