import type { VercelRequest, VercelResponse } from "@vercel/node";
import Anthropic from "@anthropic-ai/sdk";

/**
 * BizOps AI — Budget Variance Analyst
 * Serverless endpoint: given budget vs actuals by category, Claude computes the
 * variance for each line, explains it in plain English, and returns portfolio
 * totals, top risks, and concrete recommendations. Structured outputs keep the
 * JSON valid.
 */

const MODEL = "claude-opus-4-8";

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string", description: "2-4 sentence plain-English overview of the budget vs actuals picture." },
    totals: {
      type: "object",
      additionalProperties: false,
      properties: {
        budget: { type: "string", description: "Total budget across all lines, formatted e.g. '$482k'." },
        actual: { type: "string", description: "Total actual spend across all lines, formatted e.g. '$513k'." },
        variance: { type: "string", description: "Signed total variance, e.g. '+$31k' (over) or '-$12k' (under)." },
        variance_pct: { type: "number", description: "Total variance as a signed percentage, e.g. 6.4 (can be negative)." },
      },
      required: ["budget", "actual", "variance", "variance_pct"],
    },
    lines: {
      type: "array",
      description: "One entry per input category, in the order provided.",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          category: { type: "string" },
          budget: { type: "string", description: "Formatted budget, e.g. '$50k'." },
          actual: { type: "string", description: "Formatted actual, e.g. '$68k'." },
          variance: { type: "string", description: "Signed variance, e.g. '+$18k' (over) or '-$4k' (under)." },
          variance_pct: { type: "number", description: "Signed variance percentage." },
          direction: {
            type: "string",
            enum: ["over", "under", "on_track"],
            description: "'over' if actual exceeds budget (overspend), 'under' if below, 'on_track' if within ~2%.",
          },
          explanation: { type: "string", description: "Plain-English why, grounded in the numbers." },
          flag: { type: "boolean", description: "true if materially concerning (large absolute or % variance)." },
        },
        required: ["category", "budget", "actual", "variance", "variance_pct", "direction", "explanation", "flag"],
      },
    },
    risks: { type: "array", description: "Top risks implied by the variances.", items: { type: "string" } },
    recommendations: { type: "array", description: "Concrete, actionable recommendations.", items: { type: "string" } },
  },
  required: ["summary", "totals", "lines", "risks", "recommendations"],
} as const;

const SYSTEM_PROMPT = `You are a finance analyst. Given budget vs actuals by category, compute the variance for each line and explain it in plain English a non-finance exec would understand.

Rules:
- direction is 'over' if actual exceeds budget (overspend), 'under' if below, 'on_track' if within ~2%.
- variance is signed: positive/"+" means over budget (spent more than planned), negative/"-" means under budget.
- Flag lines that are materially off (large absolute or % variance).
- Provide portfolio totals, the top risks, and concrete recommendations.
- Ground everything in the provided numbers; do not invent categories.
- Keep money formatting consistent and readable (k/M).`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method not allowed. Use POST." });
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    res.status(500).json({
      error:
        "Server is not configured: ANTHROPIC_API_KEY is not set. Add it as an environment variable in your Vercel project settings.",
    });
    return;
  }

  const body = (typeof req.body === "string" ? safeParse(req.body) : req.body) ?? {};
  const lines = typeof body.lines === "string" ? body.lines : "";
  if (lines.trim().length < 12) {
    res.status(400).json({ error: "Add some budget lines first — each line as 'Category | Budget | Actual'." });
    return;
  }

  const userContent =
    "Budget vs actuals by category (one per line, 'Category | Budget | Actual'):\n" +
    lines.trim() +
    "\n\nProduce the budget variance analysis now.";

  const client = new Anthropic({ apiKey });

  try {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 9000,
      thinking: { type: "adaptive" },
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: OUTPUT_SCHEMA as unknown as Record<string, unknown> },
      },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      res.status(422).json({ error: "The model declined to analyze this budget." });
      return;
    }

    const textBlock = message.content.find((b) => b.type === "text");
    const text = textBlock && "text" in textBlock ? textBlock.text : "";
    if (!text) {
      res.status(502).json({ error: "No analysis was returned. Please try again." });
      return;
    }

    let result: unknown;
    try {
      result = JSON.parse(text);
    } catch {
      res.status(502).json({ error: "The analysis came back malformed. Please try again." });
      return;
    }

    res.status(200).json({
      result,
      usage: {
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
      },
      model: message.model,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      res.status(401).json({ error: "Anthropic authentication failed — check ANTHROPIC_API_KEY." });
      return;
    }
    if (err instanceof Anthropic.RateLimitError) {
      res.status(429).json({ error: "Rate limited by the Anthropic API. Please retry in a moment." });
      return;
    }
    if (err instanceof Anthropic.APIError) {
      res.status(502).json({ error: `Anthropic API error (${err.status ?? "?"}). Please try again.` });
      return;
    }
    res.status(500).json({ error: "Unexpected server error while analyzing the budget." });
  }
}

function safeParse(s: string): Record<string, unknown> | null {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
