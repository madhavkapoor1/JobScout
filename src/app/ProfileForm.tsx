"use client";

import { useState, useTransition } from "react";
import type { DashboardState } from "../jobs/dashboard.ts";
import { REGIONS } from "../jobs/regions.ts";
import { FIELD_PRESETS, type FieldPreset } from "../jobs/presets.ts";
import { ATS_PACKS, type AtsPack } from "../jobs/ats-companies.ts";
import {
  saveProfileAction,
  saveKeysAction,
  uploadResumeAction,
  removeResumeAction,
  type ProfilePayload,
} from "./actions.ts";
import { Field, inputClass, btnPrimary, btnGhost } from "./components.tsx";

const splitCsv = (s: string) =>
  s.split(",").map((x) => x.trim()).filter(Boolean);
const splitLines = (s: string) =>
  s.split("\n").map((x) => x.replace(/^[-•]\s*/, "").trim()).filter(Boolean);

interface ExpRow {
  title: string;
  company: string;
  start: string;
  end: string;
  bulletsText: string;
}
interface EduRow {
  degree: string;
  school: string;
  year: string;
}

const emptyExp = (): ExpRow => ({ title: "", company: "", start: "", end: "", bulletsText: "" });
const emptyEdu = (): EduRow => ({ degree: "", school: "", year: "" });

type ToggleKey =
  | "reed" | "themuse" | "adzuna" | "serpapi" | "jsearch"
  | "remotive" | "remoteok" | "arbeitnow" | "jobicy" | "himalayas" | "hackernews";

// Keyless boards (top group) are on by default and need no setup. The keyed
// aggregators (bottom group) unlock far broader, all-industry, country-specific
// coverage once a free key is in .env.
const KEYLESS_TOGGLES: { key: ToggleKey; label: string; hint: string }[] = [
  { key: "remotive", label: "Remotive", hint: "Remote roles worldwide, many industries." },
  { key: "remoteok", label: "Remote OK", hint: "Large remote feed — eng, design, sales, support, HR, finance." },
  { key: "arbeitnow", label: "Arbeitnow", hint: "Europe + remote, all industries." },
  { key: "jobicy", label: "Jobicy", hint: "Remote jobs across many industries, matched to your keywords." },
  { key: "himalayas", label: "Himalayas", hint: "80k+ live remote jobs, broad coverage." },
  { key: "themuse", label: "The Muse", hint: "US & remote roles, lighter elsewhere." },
  { key: "hackernews", label: "Hacker News “Who is hiring”", hint: "Monthly startup roles, often remote. Tech-leaning." },
];
const KEYED_TOGGLES: { key: ToggleKey; label: string; hint: string }[] = [
  { key: "serpapi", label: "Google Jobs — any country ⭐", hint: "Via SerpAPI — the universal source; reaches any field/country incl. Dubai/UAE. Free tier key." },
  { key: "jsearch", label: "JSearch — LinkedIn/Indeed/Glassdoor", hint: "One key that aggregates the big boards (LinkedIn, Indeed, Glassdoor) via Google for Jobs. Free tier on RapidAPI." },
  { key: "adzuna", label: "Adzuna (UK, Canada, India, US…)", hint: "Broad all-industry aggregator — auto-targets your chosen countries. Free API key." },
  { key: "reed", label: "Reed.co.uk (UK)", hint: "UK's biggest board, strong for legal & all sectors. Free API key." },
];

export default function ProfileForm({
  state,
  onState,
  onSaved,
}: {
  state: DashboardState;
  onState: (s: DashboardState) => void;
  onSaved: () => void;
}) {
  const ph = state.needsSetup;
  const p = state.profile;
  const s = state.search;
  const src = state.sources;
  // Round-trip what the user CONFIGURED, not the effective on/off — a keyed
  // source with its key still missing must stay ticked across saves.
  const enabled = (name: string) => src.find((x) => x.name === name)?.configEnabled ?? false;
  const keyPresent = (name: string) => src.find((x) => x.name === name)?.keyPresent ?? true;

  const [name, setName] = useState(ph ? "" : p.name);
  const [email, setEmail] = useState(ph ? "" : p.email);
  const [phone, setPhone] = useState(ph ? "" : (p.phone ?? ""));
  const [location, setLocation] = useState(ph ? "" : (p.location ?? ""));
  const [linkedin, setLinkedin] = useState(p.links?.linkedin ?? "");
  const [github, setGithub] = useState(p.links?.github ?? "");
  const [portfolio, setPortfolio] = useState(p.links?.portfolio ?? "");
  const [summary, setSummary] = useState(ph ? "" : p.summary);
  const [skills, setSkills] = useState(p.skills.join(", "));

  const [experience, setExperience] = useState<ExpRow[]>(
    ph || !p.experience.length
      ? [emptyExp()]
      : p.experience.map((e) => ({
          title: e.title,
          company: e.company,
          start: e.start,
          end: e.end,
          bulletsText: e.bullets.join("\n"),
        })),
  );
  const [education, setEducation] = useState<EduRow[]>(
    ph || !p.education.length ? [emptyEdu()] : p.education.map((e) => ({ ...e })),
  );

  const [keywords, setKeywords] = useState(s.keywords.join(", "));
  const [regions, setRegions] = useState<string[]>(s.regions ?? []);
  const [jobsAccess, setJobsAccess] = useState<"off" | "sample" | "account">(
    !enabled("thejobsapi") ? "off" : state.theJobsApiSample ? "sample" : "account",
  );
  const [locations, setLocations] = useState(s.locations.join(", "));
  const toggleRegion = (id: string) =>
    setRegions((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  const [remoteOnly, setRemoteOnly] = useState(s.remoteOnly);
  const [minScore, setMinScore] = useState(String(s.minScore ?? 12));
  const [maxAgeDays, setMaxAgeDays] = useState(String(s.maxAgeDays ?? 14));
  const [sponsorship, setSponsorship] = useState<"any" | "maybe" | "only">(s.sponsorship ?? "any");
  const [exclude, setExclude] = useState((s.excludeTitleKeywords ?? []).join(", "));
  const [excludeCompanies, setExcludeCompanies] = useState((s.excludeCompanies ?? []).join(", "));

  const [gh, setGh] = useState(state.sourceCompanies.greenhouse.join(", "));
  const [lv, setLv] = useState(state.sourceCompanies.lever.join(", "));
  const [ah, setAh] = useState(state.sourceCompanies.ashby.join(", "));
  const [wk, setWk] = useState(state.sourceCompanies.workable.join(", "));
  const [feeds, setFeeds] = useState(state.sourceCompanies.customFeeds.join("\n"));
  const [toggles, setToggles] = useState<Record<ToggleKey | "usajobs", boolean>>({
    reed: enabled("reed"),
    jsearch: enabled("jsearch"),
    themuse: enabled("themuse"),
    adzuna: enabled("adzuna"),
    serpapi: enabled("serpapi"),
    remotive: enabled("remotive"),
    remoteok: enabled("remoteok"),
    arbeitnow: enabled("arbeitnow"),
    jobicy: enabled("jobicy"),
    himalayas: enabled("himalayas"),
    hackernews: enabled("hackernews"),
    usajobs: enabled("usajobs"),
  });

  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeMsg, setResumeMsg] = useState<string | null>(null);

  async function onResumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResumeBusy(true);
    setResumeMsg(null);
    const fd = new FormData();
    fd.append("resume", file);
    const res = await uploadResumeAction(fd);
    setResumeBusy(false);
    if (res.ok) {
      onState(res.state);
      setResumeMsg("CV uploaded ✓");
    } else {
      setResumeMsg(res.error);
    }
  }

  async function onRemoveResume() {
    setResumeBusy(true);
    onState(await removeResumeAction());
    setResumeBusy(false);
    setResumeMsg(null);
  }

  function buildPayload(): ProfilePayload {
    return {
      profile: {
        name,
        email,
        phone,
        location,
        links: { linkedin, github, portfolio },
        summary,
        skills: splitCsv(skills),
        experience: experience.map((e) => ({
          title: e.title,
          company: e.company,
          start: e.start,
          end: e.end,
          bullets: splitLines(e.bulletsText),
        })),
        education,
      },
      search: {
        keywords: splitCsv(keywords),
        regions,
        locations: splitCsv(locations),
        remoteOnly,
        minScore: Number(minScore) || 0,
        maxAgeDays: Number(maxAgeDays),
        sponsorship,
        excludeTitleKeywords: splitCsv(exclude),
        excludeCompanies: splitCsv(excludeCompanies),
      },
      sources: {
        reed: toggles.reed,
        jsearch: toggles.jsearch,
        thejobsapi: jobsAccess,
        themuse: toggles.themuse,
        adzuna: toggles.adzuna,
        serpapi: toggles.serpapi,
        greenhouse: splitCsv(gh),
        lever: splitCsv(lv),
        ashby: splitCsv(ah),
        workable: splitCsv(wk),
        remotive: toggles.remotive,
        remoteok: toggles.remoteok,
        arbeitnow: toggles.arbeitnow,
        jobicy: toggles.jobicy,
        himalayas: toggles.himalayas,
        customFeeds: splitLines(feeds),
        hackernews: toggles.hackernews,
        usajobs: toggles.usajobs,
      },
    };
  }

  function applyPreset(preset: FieldPreset) {
    setKeywords(preset.keywords.join(", "));
    if (preset.exclude?.length) setExclude(preset.exclude.join(", "));
    setMsg({ kind: "ok", text: `Filled in ${preset.label} keywords — edit them, pick your countries, then Save.` });
  }

  // Merge a starter pack's handles into the ATS fields (dedup, keep existing).
  function addPack(pack: AtsPack) {
    const merge = (existing: string, extra?: string[]) => {
      const have = new Set(splitCsv(existing).map((h) => h.toLowerCase()));
      const added = (extra ?? []).filter((h) => !have.has(h.toLowerCase()));
      return [...splitCsv(existing), ...added].join(", ");
    };
    setGh((v) => merge(v, pack.handles.greenhouse));
    setLv((v) => merge(v, pack.handles.lever));
    setAh((v) => merge(v, pack.handles.ashby));
    setMsg({ kind: "ok", text: `Added the ${pack.label} companies — click Save profile to use them.` });
  }

  function save() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveProfileAction(buildPayload());
      if (res.ok) {
        onState(res.state);
        setMsg({ kind: "ok", text: "Saved! Your profile is ready." });
        onSaved();
      } else {
        setMsg({ kind: "err", text: res.error });
      }
    });
  }

  return (
    <div className="space-y-8">
      {msg && (
        <div
          className={`rounded-lg px-4 py-3 text-sm ${
            msg.kind === "ok"
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      <section className="space-y-3 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Your CV (PDF)</h2>
        {state.hasResume ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-300">
            ✓ Your CV is uploaded — it will be attached to your applications.
          </p>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Upload your CV as a PDF. It&apos;s used as-is for applications (no edits). You can update it any time.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <label className={`${btnGhost} cursor-pointer`}>
            {state.hasResume ? "Replace CV…" : "Choose PDF…"}
            <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={onResumeChange} disabled={resumeBusy} />
          </label>
          {state.hasResume && (
            <button type="button" className="text-sm text-red-600 hover:underline" onClick={onRemoveResume} disabled={resumeBusy}>
              Remove
            </button>
          )}
          {resumeBusy && <span className="text-sm text-zinc-500">Uploading…</span>}
          {resumeMsg && !resumeBusy && <span className="text-sm text-zinc-600 dark:text-zinc-300">{resumeMsg}</span>}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">About you</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
          </Field>
          <Field label="Email">
            <input className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" />
          </Field>
          <Field label="Phone">
            <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" />
          </Field>
          <Field label="Location">
            <input className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Austin, TX" />
          </Field>
          <Field label="LinkedIn">
            <input className={inputClass} value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://linkedin.com/in/you" />
          </Field>
          <Field label="GitHub / Portfolio">
            <input className={inputClass} value={github} onChange={(e) => setGithub(e.target.value)} placeholder="https://github.com/you" />
          </Field>
        </div>
        <Field label="Portfolio / website (optional)">
          <input className={inputClass} value={portfolio} onChange={(e) => setPortfolio(e.target.value)} placeholder="https://you.dev" />
        </Field>
        <Field label="Professional summary" hint="A short paragraph about who you are. Used in your cover letter.">
          <textarea className={inputClass} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label="Skills" hint="Separate with commas. These also drive job matching.">
          <textarea className={inputClass} rows={2} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="TypeScript, React, Node.js, AWS" />
        </Field>
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Work experience</h2>
          <button type="button" className={btnGhost} onClick={() => setExperience((x) => [...x, emptyExp()])}>
            + Add role
          </button>
        </div>
        {experience.map((row, i) => (
          <div key={i} className="space-y-3 rounded-lg bg-zinc-50 p-4 dark:bg-zinc-900/50">
            <div className="grid gap-3 sm:grid-cols-2">
              <input className={inputClass} value={row.title} placeholder="Job title" onChange={(e) => updateExp(setExperience, i, "title", e.target.value)} />
              <input className={inputClass} value={row.company} placeholder="Company" onChange={(e) => updateExp(setExperience, i, "company", e.target.value)} />
              <input className={inputClass} value={row.start} placeholder="Start (e.g. 2021)" onChange={(e) => updateExp(setExperience, i, "start", e.target.value)} />
              <input className={inputClass} value={row.end} placeholder="End (e.g. Present)" onChange={(e) => updateExp(setExperience, i, "end", e.target.value)} />
            </div>
            <textarea className={inputClass} rows={3} value={row.bulletsText} placeholder="One achievement per line" onChange={(e) => updateExp(setExperience, i, "bulletsText", e.target.value)} />
            {experience.length > 1 && (
              <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setExperience((x) => x.filter((_, j) => j !== i))}>
                Remove this role
              </button>
            )}
          </div>
        ))}
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Education</h2>
          <button type="button" className={btnGhost} onClick={() => setEducation((x) => [...x, emptyEdu()])}>
            + Add
          </button>
        </div>
        {education.map((row, i) => (
          <div key={i} className="grid gap-3 sm:grid-cols-3">
            <input className={inputClass} value={row.degree} placeholder="Degree" onChange={(e) => updateEdu(setEducation, i, "degree", e.target.value)} />
            <input className={inputClass} value={row.school} placeholder="School" onChange={(e) => updateEdu(setEducation, i, "school", e.target.value)} />
            <input className={inputClass} value={row.year} placeholder="Year" onChange={(e) => updateEdu(setEducation, i, "year", e.target.value)} />
          </div>
        ))}
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">What jobs to look for</h2>

        <div>
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            Quick start — pick your field
          </p>
          <p className="mb-2 text-xs text-zinc-500">
            Fills in sensible keywords for you (you can edit them after). Works for any profession.
          </p>
          <div className="flex flex-wrap gap-2">
            {FIELD_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.id}
                onClick={() => applyPreset(preset)}
                className="rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <Field label="Keywords / job titles" hint="Separate with commas. A preset above fills these in; tweak freely.">
          <input className={inputClass} value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="software engineer, full stack, react" />
        </Field>

        <div>
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">Countries / regions</p>
          <p className="mb-2 text-xs text-zinc-500">
            Pick where to search. We point each job source at these and prioritise matching roles
            (remote roles always count too). Leave all unticked to search worldwide.
          </p>
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((r) => {
              const on = regions.includes(r.id);
              return (
                <button
                  type="button"
                  key={r.id}
                  onClick={() => toggleRegion(r.id)}
                  aria-pressed={on}
                  className={`rounded-full border px-3 py-1.5 text-sm transition ${
                    on
                      ? "border-indigo-500 bg-indigo-500 text-white"
                      : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {on ? "✓ " : ""}{r.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Specific cities (optional)" hint="Narrows Reed/Adzuna/Google Jobs to these cities and ranks them higher. Add the country for precision (e.g. 'Manchester, UK'). Remote boards still show remote roles.">
            <input className={inputClass} value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="Manchester, UK" />
          </Field>
          <Field label="Minimum match score" hint="Higher = stricter. 12 is a good default.">
            <input type="number" className={inputClass} value={minScore} onChange={(e) => setMinScore(e.target.value)} />
          </Field>
          <Field label="Posted within" hint="Hide jobs older than this.">
            <select className={inputClass} value={maxAgeDays} onChange={(e) => setMaxAgeDays(e.target.value)}>
              <option value="3">Last 3 days</option>
              <option value="7">Last week</option>
              <option value="14">Last 2 weeks</option>
              <option value="30">Last month</option>
              <option value="0">Any time</option>
            </select>
          </Field>
        </div>
        <Field
          label="Visa sponsorship"
          hint="For international roles that need a work visa. “Might sponsor” hides jobs that explicitly say no; “Must offer sponsorship” keeps only jobs that clearly say they’ll sponsor (far fewer — most postings don’t mention it). Every job is tagged so you can see the signal either way."
        >
          <select className={inputClass} value={sponsorship} onChange={(e) => setSponsorship(e.target.value as "any" | "maybe" | "only")}>
            <option value="any">Show all jobs (don’t filter by sponsorship)</option>
            <option value="maybe">Might sponsor — hide jobs that rule it out</option>
            <option value="only">Must offer sponsorship (explicitly)</option>
          </select>
        </Field>
        <Field label="Exclude titles containing" hint="Comma-separated. Jobs whose title contains these are dropped.">
          <input className={inputClass} value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="intern, principal" />
        </Field>
        <Field label="Exclude companies" hint="Comma-separated. Never show jobs from these companies — your current employer, agencies, or places you've been rejected.">
          <input className={inputClass} value={excludeCompanies} onChange={(e) => setExcludeCompanies(e.target.value)} placeholder="Acme Corp, Recruiter Ltd" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={remoteOnly} onChange={(e) => setRemoteOnly(e.target.checked)} className="h-4 w-4 rounded" />
          Only show remote jobs
        </label>
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Which job sources</h2>

        <div>
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No setup needed — on by default
          </p>
          <p className="mb-2 text-xs text-zinc-500">
            These work straight away with no API key. Leave them all on for the widest search.
          </p>
          <div className="space-y-2">
            {KEYLESS_TOGGLES.map(({ key, label, hint }) => (
              <label key={key} className="flex items-start gap-3 rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900/50">
                <input
                  type="checkbox"
                  checked={toggles[key]}
                  onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded"
                />
                <span>
                  <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{label}</span>
                  <span className="block text-xs text-zinc-500">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <label className="block text-sm font-medium text-zinc-800 dark:text-zinc-200">
          The Jobs API
          <select
            className={inputClass}
            value={jobsAccess}
            onChange={(e) => setJobsAccess(e.target.value === "sample" ? "sample" : e.target.value === "account" ? "account" : "off")}
          >
            <option value="off">Off</option>
            <option value="sample">Try with free sample jobs</option>
            <option value="account">Connect your account</option>
          </select>
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            {jobsAccess === "account"
              ? (keyPresent("thejobsapi") ? "Key added. " : "Add your key below. ") + "Search employer postings in the US, Canada, UK, Australia or Germany. Each job counts toward your plan."
              : "Select the US to try 500 sample jobs refreshed daily. No account or key needed."}
          </span>
        </label>

        <div>
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            Add a free API key for full, all-industry, country-specific coverage
          </p>
          <p className="mb-2 text-xs text-zinc-500">
            The keyless boards above are remote-leaning. For on-site & local roles in your chosen
            countries (and the only way to reach <strong>Dubai/UAE</strong>), tick the source and
            paste its free key in the <strong>API keys</strong> section below.
          </p>
          <div className="space-y-2">
            {KEYED_TOGGLES.map(({ key, label, hint }) => (
              <label key={key} className="flex items-start gap-3 rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900/50">
                <input
                  type="checkbox"
                  checked={toggles[key]}
                  onChange={(e) => setToggles((t) => ({ ...t, [key]: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded"
                />
                <span className="flex-1">
                  <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{label}</span>
                  <span className="block text-xs text-zinc-500">{hint}</span>
                </span>
                {keyPresent(key) ? (
                  <span className="mt-1 shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    ✓ key added
                  </span>
                ) : (
                  <span className="mt-1 shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                    key needed
                  </span>
                )}
              </label>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            Add any job board by feed URL (RSS/Atom)
          </p>
          <p className="mb-2 text-xs text-zinc-500">
            Paste one feed URL per line — any board that publishes an RSS/Atom feed works, no code.
            E.g. <code>https://weworkremotely.com/remote-jobs.rss</code>. Jobs are filtered by your
            keywords like every other source.
          </p>
          <textarea
            className={inputClass}
            rows={3}
            value={feeds}
            onChange={(e) => setFeeds(e.target.value)}
            placeholder={"https://weworkremotely.com/remote-jobs.rss\nhttps://example.com/careers/feed"}
          />
        </div>

        <details className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <summary className="cursor-pointer text-sm font-medium text-zinc-600 dark:text-zinc-400">
            Company career pages — direct-apply jobs (optional, recommended)
          </summary>

          <div className="mt-3">
            <p className="text-xs text-zinc-500">
              <strong>Starter packs</strong> — one click adds a batch of well-known companies&apos;
              career pages. These are the cleanest jobs: you apply on the company&apos;s own form.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ATS_PACKS.map((pack) => (
                <button
                  type="button"
                  key={pack.id}
                  title={pack.hint}
                  onClick={() => addPack(pack)}
                  className="rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 transition hover:border-emerald-400 hover:text-emerald-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                >
                  + {pack.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Greenhouse handles" hint="from boards.greenhouse.io/<handle>">
              <input className={inputClass} value={gh} onChange={(e) => setGh(e.target.value)} />
            </Field>
            <Field label="Lever handles">
              <input className={inputClass} value={lv} onChange={(e) => setLv(e.target.value)} />
            </Field>
            <Field label="Ashby handles">
              <input className={inputClass} value={ah} onChange={(e) => setAh(e.target.value)} />
            </Field>
            <Field label="Workable handles">
              <input className={inputClass} value={wk} onChange={(e) => setWk(e.target.value)} />
            </Field>
          </div>
        </details>
      </section>

      <ApiKeysSection state={state} onState={onState} />

      <div className="sticky bottom-4 flex items-center gap-3">
        <button type="button" className={btnPrimary} onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </button>
        <span className="text-sm text-zinc-500">Saved locally on your computer.</span>
      </div>
    </div>
  );
}

const KEY_FIELDS: { env: string; label: string; hint: string; url: string }[] = [
  {
    env: "REED_API_KEY",
    label: "Reed.co.uk",
    hint: "UK's biggest job board — the single biggest coverage upgrade for UK roles.",
    url: "https://www.reed.co.uk/developers",
  },
  {
    env: "ADZUNA_APP_ID",
    label: "Adzuna — App ID",
    hint: "Broad aggregator for UK, Canada, India, US and more. Needs both ID and Key.",
    url: "https://developer.adzuna.com/",
  },
  {
    env: "ADZUNA_APP_KEY",
    label: "Adzuna — App Key",
    hint: "The second half of the Adzuna credentials.",
    url: "https://developer.adzuna.com/",
  },
  {
    env: "SERPAPI_KEY",
    label: "Google Jobs (SerpAPI) — the universal one ⭐",
    hint: "Pulls Google Jobs for ANY country and ANY profession — the single key that makes this work anywhere. Also the only source that reaches Dubai/UAE. Free tier.",
    url: "https://serpapi.com/",
  },
  {
    env: "JSEARCH_API_KEY",
    label: "JSearch (RapidAPI) — LinkedIn/Indeed/Glassdoor",
    hint: "One RapidAPI key that aggregates the big job boards. Sign up on RapidAPI, subscribe to JSearch (free tier), and copy your X-RapidAPI-Key.",
    url: "https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch",
  },
  {
    env: "THEJOBSAPI_KEY",
    label: "The Jobs API (account access only)",
    hint: "Full search has a free 14-day trial, then requires a subscription. Sample searches never use this key.",
    url: "https://thejobsapi.com/sign-up",
  },
  {
    env: "ANTHROPIC_API_KEY",
    label: "Claude (Anthropic) — AI cover letters",
    hint: "With this key, each cover letter is written by AI for that specific job (≈ a penny per letter). Without it, letters use the standard template.",
    url: "https://console.anthropic.com/",
  },
];

function ApiKeysSection({
  state,
  onState,
}: {
  state: DashboardState;
  onState: (s: DashboardState) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const dirty = Object.values(values).some((v) => v.trim());

  async function saveKeys() {
    setSaving(true);
    setMsg(null);
    const res = await saveKeysAction(values);
    setSaving(false);
    if (res.ok) {
      onState(res.state);
      setValues({});
      setMsg({ kind: "ok", text: "Keys saved — they take effect on the next search." });
    } else {
      setMsg({ kind: "err", text: res.error });
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">API keys</h2>
      <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
        <strong>Want jobs in any country, any field?</strong> The free boards lean towards remote
        tech roles. Add the <strong>Google Jobs (SerpAPI)</strong> key below — that one key pulls
        real listings for whatever field and country you set in your profile, anywhere in the world.
      </div>
      <p className="text-xs text-zinc-500">
        Each key is free (or has a free tier) unless marked paid, and takes about two minutes to
        get — click a name to open its signup page. Keys are stored only on this computer and
        shared by everyone using this app. Saved keys are never shown; paste a new value to
        replace one.
      </p>
      <div className="space-y-3">
        {KEY_FIELDS.map(({ env, label, hint, url }) => (
          <div key={env} className="rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900/50">
            <div className="flex items-center justify-between gap-2">
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {label} ↗
              </a>
              {state.keys[env as keyof typeof state.keys] && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  ✓ saved
                </span>
              )}
            </div>
            <p className="mb-2 text-xs text-zinc-500">{hint}</p>
            <input
              type="password"
              autoComplete="off"
              className={inputClass}
              placeholder={
                state.keys[env as keyof typeof state.keys]
                  ? "Saved — paste a new key to replace it"
                  : "Paste your key here"
              }
              value={values[env] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [env]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={btnPrimary} onClick={saveKeys} disabled={saving || !dirty}>
          {saving ? "Saving…" : "Save keys"}
        </button>
        {msg && (
          <span
            className={`text-sm ${
              msg.kind === "ok"
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-red-600 dark:text-red-300"
            }`}
          >
            {msg.text}
          </span>
        )}
      </div>
    </section>
  );
}

function updateExp(
  setExperience: React.Dispatch<React.SetStateAction<ExpRow[]>>,
  i: number,
  key: keyof ExpRow,
  value: string,
) {
  setExperience((rows) => rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
}
function updateEdu(
  setEducation: React.Dispatch<React.SetStateAction<EduRow[]>>,
  i: number,
  key: keyof EduRow,
  value: string,
) {
  setEducation((rows) => rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
}
