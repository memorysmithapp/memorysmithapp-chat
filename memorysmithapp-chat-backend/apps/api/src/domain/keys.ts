/**
 * The keys of a subscription's data (INV-09). Every key of the data table
 * starts with the subscription, and this is the only place that writes one:
 * the store takes the subscription when it is opened, from the subscription
 * the API resolved from the verified token, so no request can name another.
 */

export const SUBSCRIPTION_PREFIX = 'SUB#';

export class Keys {
  readonly root: string;

  constructor(readonly subscriptionId: string) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(subscriptionId)) {
      throw new Error(`"${subscriptionId}" is not a subscription id.`);
    }
    this.root = `${SUBSCRIPTION_PREFIX}${subscriptionId}`;
  }

  storage() {
    return { pk: this.root, sk: 'STORAGE' };
  }
  project(id: string) {
    return { pk: this.root, sk: `PROJECT#${id}` };
  }
  conversation(id: string) {
    return { pk: this.root, sk: `CONV#${id}` };
  }
  messages(conversationId: string) {
    return `${this.root}#CONV#${conversationId}`;
  }
  message(conversationId: string, sequence: number) {
    return { pk: this.messages(conversationId), sk: `MSG#${String(sequence).padStart(6, '0')}` };
  }
  attachment(id: string) {
    return { pk: this.root, sk: `ATT#${id}` };
  }
  agent(id: string) {
    return { pk: this.root, sk: `AGENT#${id}` };
  }
  usage(month: string, model?: string) {
    return { pk: this.root, sk: model ? `USAGE#${month}#MODEL#${model}` : `USAGE#${month}` };
  }
  calls(month: string) {
    return `${this.root}#CALLS#${month}`;
  }
  run(id: string) {
    return { pk: this.root, sk: `RUN#${id}` };
  }
}

/** An identifier of the chat's own: 22 characters of base64url, from 16 random bytes. */
export function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString('base64url');
}
