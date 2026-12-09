/**
 * The one shape of storage the chat uses: items under a partition key and a
 * sort key, as DynamoDB holds them. The stores of the chat are written against
 * this port; `dynamo.ts` adapts it to DynamoDB, and `MemoryTable` holds it in
 * memory for the tests.
 */

export interface Item {
  readonly pk: string;
  readonly sk: string;
  readonly [attribute: string]: unknown;
}

export interface Table {
  get(pk: string, sk: string): Promise<Item | undefined>;
  put(item: Item): Promise<void>;
  delete(pk: string, sk: string): Promise<void>;
  /** The items of a partition, or those whose sort key starts with `prefix`, in order of their sort key. */
  query(pk: string, prefix?: string): Promise<Item[]>;
  /**
   * Adds to numeric attributes at once, creating the item if needed. With a
   * ceiling, the addition happens only if the attribute stays at or under it,
   * and answers whether it happened.
   */
  add(pk: string, sk: string, deltas: Readonly<Record<string, number>>, ceiling?: { attribute: string; max: number }): Promise<boolean>;
  /** Every item of the table: for the reports of the owner, never for a request. */
  scan(): Promise<Item[]>;
}

export class MemoryTable implements Table {
  readonly items = new Map<string, Item>();

  private key(pk: string, sk: string) {
    return `${pk}\u0000${sk}`;
  }
  async get(pk: string, sk: string) {
    const item = this.items.get(this.key(pk, sk));
    return item ? structuredClone(item) : undefined;
  }
  async put(item: Item) {
    this.items.set(this.key(item.pk, item.sk), structuredClone(item));
  }
  async delete(pk: string, sk: string) {
    this.items.delete(this.key(pk, sk));
  }
  async query(pk: string, prefix?: string) {
    // DynamoDB refuses an empty string as a key attribute's value, so begins_with(sk, '') too.
    if (prefix === '') throw new Error('The AttributeValue for a key attribute cannot contain an empty string value. Key: sk');
    return [...this.items.values()]
      .filter((item) => item.pk === pk && item.sk.startsWith(prefix ?? ''))
      .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0))
      .map((item) => structuredClone(item));
  }
  async add(pk: string, sk: string, deltas: Readonly<Record<string, number>>, ceiling?: { attribute: string; max: number }) {
    const current = (await this.get(pk, sk)) ?? { pk, sk };
    if (ceiling) {
      const value = Number(current[ceiling.attribute] ?? 0) + (deltas[ceiling.attribute] ?? 0);
      if (value > ceiling.max) return false;
    }
    const next: Record<string, unknown> = { ...current };
    for (const [attribute, delta] of Object.entries(deltas)) next[attribute] = Number(next[attribute] ?? 0) + delta;
    await this.put(next as Item);
    return true;
  }
  async scan() {
    return [...this.items.values()].map((item) => structuredClone(item));
  }
}
