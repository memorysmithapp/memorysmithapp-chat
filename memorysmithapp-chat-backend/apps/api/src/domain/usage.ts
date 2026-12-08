/**
 * The usage quota and the budgets, held before a model is called (RN-USE-002):
 * a call that could pass what is left is refused, or its output capped to what
 * is left, so the subscription's month never ends far past its quota.
 */

import type { CatalogModel } from './catalog.js';

/** The calendar month a call counts in, in UTC: `2026-12`. */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** When the usage of a month renews: the first day of the next month, UTC. */
export function renewalOf(date: Date): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** A rough count of the tokens of a text, four characters each, to estimate a call before it is made. */
export function estimateTokens(characters: number): number {
  return Math.ceil(characters / 4);
}

/** The fewest output tokens a call is worth making with. */
export const MIN_OUTPUT_TOKENS = 256;

export type Allowance =
  | { readonly ok: true; readonly maxTokens: number }
  | { readonly ok: false; readonly left: number };

/**
 * How many output tokens a call may ask for with `left` US$ to spend: the
 * input it will send is paid first, at its estimated size, and what remains
 * buys output; less than MIN_OUTPUT_TOKENS refuses the call.
 */
export function allowanceOf(model: CatalogModel, left: number, inputCharacters: number): Allowance {
  const input = (estimateTokens(inputCharacters) * model.price.input) / 1_000_000;
  const remaining = left - input;
  const affordable = model.price.output > 0 ? Math.floor((remaining * 1_000_000) / model.price.output) : model.maxOutputTokens;
  const maxTokens = Math.min(model.maxOutputTokens, affordable);
  if (remaining <= 0 || maxTokens < MIN_OUTPUT_TOKENS) return { ok: false, left };
  return { ok: true, maxTokens };
}

export function dollars(value: number): string {
  return `US$ ${value < 0.01 && value > 0 ? value.toFixed(4) : value.toFixed(2)}`;
}
