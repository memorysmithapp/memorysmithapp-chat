/**
 * The models the chat offers, each with what it can take and what it costs.
 *
 * A subscription's entitlement names models of this catalog and no other
 * (RN-SUB-003). The prices are those of the AWS Price List API for us-east-1,
 * read on 2026-12-08 (*observed*): the geographic cross-region profiles (`us.`)
 * cost what the region does, which for Anthropic's models includes the 10 %
 * of a geographic profile. They are US dollars per million tokens; the cost
 * of a call is an estimate the chat meters against the usage quota
 * (RN-USE-001), and the bill is AWS's.
 */

export interface ModelPrice {
  /** US$ per million input tokens. */
  readonly input: number;
  /** US$ per million output tokens. */
  readonly output: number;
  /** US$ per million input tokens read from the prompt cache. */
  readonly cacheRead: number;
  /** US$ per million input tokens written to the prompt cache. */
  readonly cacheWrite: number;
}

export interface CatalogModel {
  /** The id a subscription names and the page shows. */
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  /** What it does well, as a team's lead reads it to choose an executor (RN-DEL-001). */
  readonly strengths: string;
  /** What the application inference profile copies: a system inference profile or a foundation model. */
  readonly source: { readonly kind: 'inference-profile' | 'foundation-model'; readonly id: string };
  /** The foundation model behind it, and the regions a geographic profile routes it to. */
  readonly foundationModel: string;
  readonly regions: readonly string[];
  readonly price: ModelPrice;
  /** The most output tokens one call may ask for. */
  readonly maxOutputTokens: number;
  readonly documents: boolean;
  readonly images: boolean;
  /** Whether a cache point may follow the system prompt. */
  readonly cache: boolean;
}

const US = ['us-east-1', 'us-east-2', 'us-west-2'] as const;

const profile = (id: string) => ({ kind: 'inference-profile', id: `us.${id}` }) as const;

export const CATALOG: readonly CatalogModel[] = [
  {
    id: 'amazon.nova-micro',
    name: 'Amazon Nova Micro',
    provider: 'Amazon',
    strengths: 'Text only, the cheapest: short answers, classification, extraction.',
    source: profile('amazon.nova-micro-v1:0'),
    foundationModel: 'amazon.nova-micro-v1:0',
    regions: US,
    price: { input: 0.035, output: 0.14, cacheRead: 0.00875, cacheWrite: 0 },
    maxOutputTokens: 10_000,
    documents: false,
    images: false,
    cache: true,
  },
  {
    id: 'amazon.nova-lite',
    name: 'Amazon Nova Lite',
    provider: 'Amazon',
    strengths: 'Cheap and fast, reads documents and images: summaries and simple tasks.',
    source: profile('amazon.nova-lite-v1:0'),
    foundationModel: 'amazon.nova-lite-v1:0',
    regions: US,
    price: { input: 0.06, output: 0.24, cacheRead: 0.015, cacheWrite: 0 },
    maxOutputTokens: 10_000,
    documents: true,
    images: true,
    cache: true,
  },
  {
    id: 'amazon.nova-pro',
    name: 'Amazon Nova Pro',
    provider: 'Amazon',
    strengths: 'Balanced: longer tasks over documents and images.',
    source: profile('amazon.nova-pro-v1:0'),
    foundationModel: 'amazon.nova-pro-v1:0',
    regions: US,
    price: { input: 0.8, output: 3.2, cacheRead: 0.2, cacheWrite: 0 },
    maxOutputTokens: 10_000,
    documents: true,
    images: true,
    cache: true,
  },
  {
    id: 'amazon.nova-2-lite',
    name: 'Amazon Nova 2 Lite',
    provider: 'Amazon',
    strengths: 'Reasoning at a low price: multi-step tasks with tools.',
    source: profile('amazon.nova-2-lite-v1:0'),
    foundationModel: 'amazon.nova-2-lite-v1:0',
    regions: US,
    price: { input: 0.33, output: 2.75, cacheRead: 0.0825, cacheWrite: 0 },
    maxOutputTokens: 16_000,
    documents: true,
    images: true,
    cache: true,
  },
  {
    id: 'openai.gpt-oss-120b',
    name: 'gpt-oss-120b',
    provider: 'OpenAI',
    strengths: 'Open-weight reasoning model, text only: analysis and code at a low price.',
    source: { kind: 'foundation-model', id: 'openai.gpt-oss-120b-1:0' },
    foundationModel: 'openai.gpt-oss-120b-1:0',
    regions: ['us-east-1'],
    price: { input: 0.15, output: 0.6, cacheRead: 0, cacheWrite: 0 },
    maxOutputTokens: 16_000,
    documents: false,
    images: false,
    cache: false,
  },
  {
    id: 'anthropic.claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    provider: 'Anthropic',
    strengths: 'Fast and capable: executing subtasks, tool use, drafts.',
    source: profile('anthropic.claude-haiku-4-5-20251001-v1:0'),
    foundationModel: 'anthropic.claude-haiku-4-5-20251001-v1:0',
    regions: US,
    price: { input: 1.1, output: 5.5, cacheRead: 0.11, cacheWrite: 1.375 },
    maxOutputTokens: 32_000,
    documents: true,
    images: true,
    cache: true,
  },
  {
    id: 'anthropic.claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    provider: 'Anthropic',
    strengths: 'Strong all-rounder: writing, code and agentic work; a good executor.',
    source: profile('anthropic.claude-sonnet-5-5'),
    foundationModel: 'anthropic.claude-sonnet-5-5',
    regions: US,
    price: { input: 2.2, output: 11, cacheRead: 0.11, cacheWrite: 2.75 },
    maxOutputTokens: 32_000,
    documents: true,
    images: true,
    cache: true,
  },
  {
    id: 'anthropic.claude-opus-5-5',
    name: 'Claude Opus 5.5',
    provider: 'Anthropic',
    strengths: 'The most capable: planning, review and hard problems; a good orchestrator.',
    source: profile('anthropic.claude-opus-5-5'),
    foundationModel: 'anthropic.claude-opus-5-5',
    regions: US,
    price: { input: 4.4, output: 22, cacheRead: 0.22, cacheWrite: 5.5 },
    maxOutputTokens: 32_000,
    documents: true,
    images: true,
    cache: true,
  },
];

export function modelOf(id: string): CatalogModel | undefined {
  return CATALOG.find((model) => model.id === id);
}

/** US$ per guardrail text unit of a content or topic policy (US$ 0.15 per 1,000 units), *observed* as above. */
export const GUARDRAIL_UNIT_PRICE = 0.00015;

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

/** The estimated cost of one call, in US$. */
export function costOf(model: CatalogModel, usage: TokenUsage, guardrailUnits = 0): number {
  const { price } = model;
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
      1_000_000 +
    guardrailUnits * GUARDRAIL_UNIT_PRICE
  );
}
