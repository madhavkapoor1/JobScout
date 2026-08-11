/**
 * AI-tailored cover letters via the Anthropic API. Entirely optional: when no
 * ANTHROPIC_API_KEY is set (or the call fails), callers fall back to the
 * {{token}} template, so the app never depends on the network to queue jobs.
 */
import Anthropic from "@anthropic-ai/sdk";
import { env } from "./config.ts";
import type { Job, Profile } from "./types.ts";

const MODEL = "claude-sonnet-5";

/** True when AI-tailored cover letters are available. */
export function aiEnabled(): boolean {
  return !!env("ANTHROPIC_API_KEY");
}

function profileSummary(profile: Profile): string {
  const lines = [
    `Name: ${profile.name}`,
    profile.location ? `Location: ${profile.location}` : "",
    `Summary: ${profile.summary}`,
    `Skills: ${profile.skills.join(", ")}`,
    "",
    "Experience:",
    ...profile.experience.map((e) => {
      const bullets = e.bullets.map((b) => `    - ${b}`).join("\n");
      return `  ${e.title}, ${e.company} (${e.start}–${e.end})${bullets ? "\n" + bullets : ""}`;
    }),
    "",
    "Education:",
    ...profile.education.map((e) => `  ${e.degree}, ${e.school} (${e.year})`),
  ];
  return lines.filter(Boolean).join("\n");
}

/**
 * Write a cover letter tailored to this specific job, or undefined when AI is
 * unavailable or the request fails (callers use the template instead).
 */
export async function aiCoverLetter(job: Job, profile: Profile): Promise<string | undefined> {
  const apiKey = env("ANTHROPIC_API_KEY");
  if (!apiKey) return undefined;

  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  const description = job.description.slice(0, 6000);

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      thinking: { type: "adaptive" },
      system:
        "You write concise, professional cover letters for job applications. " +
        "Use only facts provided about the candidate — never invent employers, qualifications, dates, or achievements. " +
        "Ground the opening in a REAL detail from the job posting (their mission, product, or what the team does) to show the letter was written for this specific company — but never fabricate a detail that isn't in the posting. " +
        "Match the tone and conventions of the job's market (e.g. UK roles get UK English and conventions). " +
        "Output plain text only: no markdown, no placeholders, no commentary before or after the letter.",
      messages: [
        {
          role: "user",
          content:
            `Write a cover letter of about 150 words (three short paragraphs) from this candidate for this job.\n\n` +
            `# Candidate\n${profileSummary(profile)}\n\n` +
            `# Job\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\n\n` +
            `Description:\n${description}\n\n` +
            `Structure it as exactly three paragraphs after the greeting:\n` +
            `1. Why the candidate is drawn to THIS company — reference a specific, real detail from the posting above (their mission/product/what they do). If the posting is thin, reference the role itself rather than inventing a detail.\n` +
            `2. How the candidate would contribute, tying their real skills and experience to what this role asks for.\n` +
            `3. A brief, warm closing.\n\n` +
            `Begin with today's greeting to the hiring team and sign off with the candidate's name. Keep it to roughly 150 words total.`,
        },
      ],
    });

    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    return text || undefined;
  } catch (err) {
    // Never block queueing on an API hiccup — the template letter still works.
    console.warn(`  [ai] cover letter for "${job.title}" failed: ${(err as Error).message}`);
    return undefined;
  }
}

export interface TailoredResume {
  /** A summary paragraph rewritten to foreground overlap with this job. */
  summary: string;
  /** The candidate's OWN skills, reordered so job-relevant ones come first. */
  skills: string[];
}

/**
 * Tailor the résumé's summary + skill emphasis to a specific posting. Strictly
 * grounded: it may rephrase and reprioritise, but must not invent skills or
 * experience the candidate doesn't have. Returns undefined when AI is
 * unavailable or the response can't be trusted (callers use the profile as-is).
 */
export async function aiTailorResume(job: Job, profile: Profile): Promise<TailoredResume | undefined> {
  const apiKey = env("ANTHROPIC_API_KEY");
  if (!apiKey) return undefined;

  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  const description = job.description.slice(0, 6000);
  const ownSkills = profile.skills.map((s) => s.toLowerCase());

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 900,
      thinking: { type: "adaptive" },
      system:
        "You tailor a candidate's résumé to a specific job to improve ATS screening — honestly. " +
        "You may rephrase the summary and reorder/select from the candidate's EXISTING skills to foreground what this job needs. " +
        "You must NEVER invent skills, tools, employers, or achievements the candidate did not list. Every skill you return must come from the candidate's own skill list. " +
        "Reply with ONLY a JSON object: {\"summary\": string (2-3 sentences), \"skills\": string[] (the candidate's own skills, most job-relevant first)}. No markdown, no commentary.",
      messages: [
        {
          role: "user",
          content:
            `Tailor this candidate's summary and skill emphasis for the job below.\n\n` +
            `# Candidate\n${profileSummary(profile)}\n\n` +
            `# Job\nTitle: ${job.title}\nCompany: ${job.company}\n\nDescription:\n${description}\n\n` +
            `Return JSON only. The "skills" array must be a reordering/subset of the candidate's listed skills — do not add any new ones.`,
        },
      ],
    });

    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    const parsed = JSON.parse(json) as { summary?: unknown; skills?: unknown };

    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
    // Safety net: keep only skills the candidate actually has, so the model can
    // never smuggle in a fabricated one even if the prompt is ignored.
    const skills = Array.isArray(parsed.skills)
      ? parsed.skills
          .map((s) => String(s).trim())
          .filter((s) => ownSkills.includes(s.toLowerCase()))
      : [];
    if (!summary || !skills.length) return undefined;

    // Append any of the candidate's skills the model dropped, so nothing is lost.
    const chosen = new Set(skills.map((s) => s.toLowerCase()));
    for (const s of profile.skills) if (!chosen.has(s.toLowerCase())) skills.push(s);

    return { summary, skills };
  } catch (err) {
    console.warn(`  [ai] résumé tailoring for "${job.title}" failed: ${(err as Error).message}`);
    return undefined;
  }
}
