import { fetchJson } from "../http.ts";
import { env } from "../config.ts";
import { parseLocations } from "../locations.ts";
import { googleLocations } from "../regions.ts";
import type { AppConfig, JobSource, RawJob } from "../types.ts";

interface JSearchJob {
  job_id?: string;
  job_title?: string;
  employer_name?: string;
  job_publisher?: string;
  job_apply_link?: string;
  job_description?: string;
  job_city?: string;
  job_state?: string;
  job_country?: string;
  job_location?: string; // newer field: a pre-joined location string
  job_is_remote?: boolean;
  job_employment_type?: string;
  job_posted_at_datetime_utc?: string;
}

/** date_posted filter value for JSearch, derived from the freshness window. */
function datePosted(maxAgeDays: number | undefined): string {
  if (!maxAgeDays || maxAgeDays <= 0) return "all";
  if (maxAgeDays <= 1) return "today";
  if (maxAgeDays <= 3) return "3days";
  if (maxAgeDays <= 7) return "week";
  return "month";
}

/** Locations to query (cities > regions > worldwide), mirroring the Google Jobs source. */
function queryLocations(config: AppConfig): (string | undefined)[] {
  const { cities } = parseLocations(config.search.locations);
  if (cities.length) return cities;
  if (config.search.regions?.length) return googleLocations(config.search.regions);
  return [undefined];
}

// Protect the RapidAPI free tier: cap how many keyword×location calls one run makes.
const MAX_QUERIES = 12;

/**
 * JSearch (RapidAPI) — a single aggregator that returns Google-for-Jobs results
 * sourced from LinkedIn, Indeed, Glassdoor, ZipRecruiter and more. A legitimate
 * API alternative to scraping those sites directly. Needs JSEARCH_API_KEY (a
 * RapidAPI key; free tier available at https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch).
 */
export const jsearch: JobSource = {
  name: "jsearch",
  isEnabled: (c) => c.sources.jsearch?.enabled === true && !!env("JSEARCH_API_KEY"),
  async fetch(config: AppConfig): Promise<RawJob[]> {
    const key = env("JSEARCH_API_KEY")!;
    const headers = { "X-RapidAPI-Key": key, "X-RapidAPI-Host": "jsearch.p.rapidapi.com" };
    const dp = datePosted(config.search.maxAgeDays);

    const locations = queryLocations(config);
    const queries = config.search.keywords
      .flatMap((kw) => locations.map((loc) => ({ kw, loc })))
      .slice(0, MAX_QUERIES);

    const batches = await Promise.all(
      queries.map(async ({ kw, loc }): Promise<JSearchJob[]> => {
        try {
          const q = encodeURIComponent(loc ? `${kw} in ${loc}` : kw);
          // JSearch's search endpoint is /search-v2, which nests results under
          // data.jobs (the older /search returned data as an array and now 404s).
          const data = await fetchJson<{ data?: { jobs?: JSearchJob[] } }>(
            `https://jsearch.p.rapidapi.com/search-v2?query=${q}&page=1&num_pages=1&date_posted=${dp}`,
            { headers },
          );
          return data.data?.jobs ?? [];
        } catch (err) {
          console.warn(`  [jsearch] "${kw}"${loc ? ` @ ${loc}` : ""}: ${(err as Error).message}`);
          return [];
        }
      }),
    );

    const out: RawJob[] = [];
    const seen = new Set<string>();
    for (const j of batches.flat()) {
      const url = j.job_apply_link ?? "";
      const key2 = j.job_id ?? url ?? `${j.employer_name}|${j.job_title}`;
      if (!j.job_title || seen.has(key2)) continue;
      seen.add(key2);
      const location =
        j.job_location ??
        [j.job_city, j.job_state, j.job_country].filter(Boolean).join(", ");
      out.push({
        source: "jsearch",
        sourceId: j.job_id,
        title: j.job_title,
        company: j.employer_name ?? j.job_publisher ?? "Unknown",
        location,
        url,
        description: j.job_description ?? "",
        employmentType: j.job_employment_type,
        remote: j.job_is_remote,
        postedAt: j.job_posted_at_datetime_utc,
      });
    }
    return out;
  },
};
