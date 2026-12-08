/**
 * The subscriptions of an environment, one per person, keyed by the `sub` of
 * their MemorySmith account: the one index from a verified token to the data
 * of a subscription (INV-09). The API only reads it; `pnpm tools` writes it.
 */

import type { Subscription } from '../domain/subscription.js';
import type { Item, Table } from './table.js';

const keyOf = (personId: string) => ({ pk: `PERSON#${personId}`, sk: 'SUBSCRIPTION' });

const subscriptionOf = (item: Item): Subscription => {
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest as unknown as Subscription;
};

export class Subscriptions {
  constructor(private readonly table: Table) {}

  async ofPerson(personId: string): Promise<Subscription | undefined> {
    const item = await this.table.get(keyOf(personId).pk, keyOf(personId).sk);
    return item ? subscriptionOf(item) : undefined;
  }

  async put(subscription: Subscription): Promise<void> {
    await this.table.put({ ...keyOf(subscription.personId), ...subscription });
  }

  async all(): Promise<Subscription[]> {
    return (await this.table.scan()).filter((item) => item.sk === 'SUBSCRIPTION').map(subscriptionOf);
  }
}
