/**
 * Curated "starter packs" of company ATS handles, so a user gets hundreds of
 * real, direct-apply company career pages without hunting for handles one by
 * one. Each handle is the slug in the board URL, e.g. boards.greenhouse.io/<gh>,
 * jobs.lever.co/<lever>, jobs.ashbyhq.com/<ashby>.
 *
 * Handles are best-effort: an unknown/stale handle simply returns no jobs (the
 * source catches per-company errors), so a wrong entry is harmless, never fatal.
 * The Profile form appends a pack's handles to the user's existing lists.
 */
export interface AtsHandles {
  greenhouse?: string[];
  lever?: string[];
  ashby?: string[];
}

export interface AtsPack {
  id: string;
  label: string;
  /** One-line description shown next to the button. */
  hint: string;
  handles: AtsHandles;
}

export const ATS_PACKS: AtsPack[] = [
  {
    id: "tech",
    label: "Tech & startups",
    hint: "Well-known tech companies and startups (Stripe, Airbnb, Reddit, Databricks…).",
    handles: {
      greenhouse: [
        "stripe", "airbnb", "coinbase", "databricks", "robinhood", "dropbox",
        "instacart", "reddit", "lyft", "pinterest", "doordash", "brex", "plaid",
        "gusto", "asana", "twilio", "cloudflare", "hashicorp", "samsara",
        "affirm", "flexport", "benchling", "scaleai", "ramp", "notion",
      ],
      lever: ["netflix", "figma", "kickstarter", "brex", "attentive"],
      ashby: ["openai", "ramp", "linear", "vercel", "runwayml", "clipboardhealth"],
    },
  },
  {
    id: "fintech",
    label: "Fintech & banking",
    hint: "Payments, banking and finance (Monzo, GoCardless, Wise, Revolut…).",
    handles: {
      greenhouse: [
        "monzo", "gocardless", "tide", "stripe", "affirm", "brex", "plaid",
        "marqeta", "chime", "wise", "sofi", "betterment",
      ],
      lever: ["revolut", "checkout"],
    },
  },
  {
    id: "uk",
    label: "UK companies",
    hint: "UK-based employers across sectors (Monzo, Wayve, Trustpilot, Deliveroo…).",
    handles: {
      greenhouse: [
        "monzo", "gocardless", "trustpilot", "wayve", "tide", "deliveroo",
        "starlingbank", "octopusenergy", "improbable", "babylonhealth",
      ],
      lever: ["revolut", "checkout"],
    },
  },
  {
    id: "ai",
    label: "AI & ML",
    hint: "AI-focused labs and companies (OpenAI, Anthropic, Scale, Hugging Face…).",
    handles: {
      greenhouse: ["scaleai", "databricks", "wayve", "cohere"],
      ashby: ["openai", "anthropic", "runwayml", "huggingface", "elevenlabs", "perplexity-ai"],
    },
  },
  {
    id: "health",
    label: "Health & biotech",
    hint: "Healthcare and life-sciences employers (Benchling, Ro, Cityblock…).",
    handles: {
      greenhouse: ["benchling", "ro", "cityblock", "devoted", "included-health"],
      ashby: ["clipboardhealth"],
    },
  },
];

export function findPack(id: string): AtsPack | undefined {
  return ATS_PACKS.find((p) => p.id === id);
}
