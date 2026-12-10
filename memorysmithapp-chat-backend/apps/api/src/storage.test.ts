import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_PREFIX } from './domain/keys.js';
import { answer, ScriptedModel, subscriptionOf, world } from './test-support.js';

const created = async (response: Response) => (await response.json()) as Record<string, Record<string, unknown>>;

describe('projects, conversations and attachments (RN-STO-001 to RN-STO-004)', () => {
  it('keeps a project, its conversations and an attachment', async () => {
    const { as, objects } = await world();
    const { project } = await created(await as('/api/projects', { method: 'POST', json: { name: 'Thesis', instructions: 'Write formally.' } }));
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: { projectId: project!['id'] } }));
    expect(conversation!['projectId']).toBe(project!['id']);
    const { attachment, upload } = await created(await as('/api/attachments', { method: 'POST', json: { name: 'notes.pdf', size: 1000, projectId: project!['id'] } }));
    expect(attachment!['state']).toBe('pending');
    expect(upload!['url']).toBeTruthy();
    // Not arrived yet: it stays pending.
    expect((await as(`/api/attachments/${attachment!['id']}/complete`, { method: 'POST' })).status).toBe(409);
    objects.stored.set(`sub-ana-0001/${attachment!['id']}`, new Uint8Array(1000));
    const done = await created(await as(`/api/attachments/${attachment!['id']}/complete`, { method: 'POST' }));
    expect(done['attachment']!['state']).toBe('ready');

    const projects = (await created(await as('/api/projects')))['projects'] as unknown as unknown[];
    const conversations = (await created(await as('/api/conversations')))['conversations'] as unknown as unknown[];
    expect(projects).toHaveLength(1);
    expect(conversations).toHaveLength(1);
    const me = (await (await as('/api/me')).json()) as { subscription: { storage: { usedBytes: number } } };
    expect(me.subscription.storage.usedBytes).toBe(1000);
  });

  it('refuses an upload past the storage quota before any byte is stored', async () => {
    const { as, objects } = await world({ subscriptions: [subscriptionOf({ storageQuotaBytes: 1500 })] });
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: {} }));
    expect((await as('/api/attachments', { method: 'POST', json: { name: 'a.txt', size: 1000, conversationId: conversation!['id'] } })).status).toBe(201);
    const refused = await as('/api/attachments', { method: 'POST', json: { name: 'b.txt', size: 1000, conversationId: conversation!['id'] } });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'storage_quota' });
    expect(objects.stored.size).toBe(0);
  });

  it('refuses a file a model cannot read, or one too large for it', async () => {
    const { as } = await world();
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: {} }));
    expect((await as('/api/attachments', { method: 'POST', json: { name: 'a.exe', size: 10, conversationId: conversation!['id'] } })).status).toBe(400);
    expect((await as('/api/attachments', { method: 'POST', json: { name: 'a.png', size: 5_000_000, conversationId: conversation!['id'] } })).status).toBe(400);
  });

  it('destroys a conversation with its messages and attachments, and gives its room back', async () => {
    const { as, objects, tables } = await world({ model: new ScriptedModel([answer('Hello')]) });
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: {} }));
    const id = conversation!['id'] as string;
    await (await as(`/api/conversations/${id}/messages`, { method: 'POST', json: { text: 'Hi' } })).text();
    const { attachment } = await created(await as('/api/attachments', { method: 'POST', json: { name: 'a.txt', size: 100, conversationId: id } }));
    objects.stored.set(`sub-ana-0001/${attachment!['id']}`, new Uint8Array(100));
    await as(`/api/attachments/${attachment!['id']}/complete`, { method: 'POST' });
    const used = async () => ((await (await as('/api/me')).json()) as { subscription: { storage: { usedBytes: number } } }).subscription.storage.usedBytes;
    expect(await used()).toBeGreaterThan(100);

    expect((await as(`/api/conversations/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(await used()).toBe(0);
    expect(objects.stored.size).toBe(0);
    expect([...tables.data.items.values()].filter((item) => item.sk.startsWith('MSG#') || item.sk.startsWith('CONV#') || item.sk.startsWith('ATT#'))).toEqual([]);
  });

  it('gives the attachments not yet sent to the next message, which keeps them', async () => {
    const { as, objects } = await world({ model: new ScriptedModel([answer('Read'), answer('Again')]) });
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: {} }));
    const id = conversation!['id'] as string;
    const { attachment } = await created(await as('/api/attachments', { method: 'POST', json: { name: 'a.txt', size: 100, conversationId: id } }));
    objects.stored.set(`sub-ana-0001/${attachment!['id']}`, new Uint8Array(100));
    await as(`/api/attachments/${attachment!['id']}/complete`, { method: 'POST' });

    await (await as(`/api/conversations/${id}/messages`, { method: 'POST', json: { text: 'Summarize it' } })).text();
    await (await as(`/api/conversations/${id}/messages`, { method: 'POST', json: { text: 'And now?' } })).text();
    const { messages } = (await (await as(`/api/conversations/${id}`)).json()) as { messages: { role: string; meta?: Record<string, unknown> }[] };
    const asked = messages.filter((m) => m.role === 'user');
    expect(asked[0]!.meta?.['attachments']).toEqual([{ id: attachment!['id'], name: 'a.txt', size: 100 }]);
    expect(asked[1]!.meta?.['attachments']).toBeUndefined();
    const { attachments } = (await (await as(`/api/attachments?conversationId=${id}`)).json()) as { attachments: { messageAt?: string }[] };
    expect(attachments[0]!.messageAt).toEqual(expect.any(String));

    const refused = await as(`/api/attachments/${attachment!['id']}`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    expect(objects.stored.size).toBe(1);
  });

  it('destroys a project with its conversations and attachments', async () => {
    const { as } = await world();
    const { project } = await created(await as('/api/projects', { method: 'POST', json: { name: 'P' } }));
    await as('/api/conversations', { method: 'POST', json: { projectId: project!['id'] } });
    await as('/api/attachments', { method: 'POST', json: { name: 'a.md', size: 10, projectId: project!['id'] } });
    expect((await as(`/api/projects/${project!['id']}`, { method: 'DELETE' })).status).toBe(200);
    expect(((await created(await as('/api/conversations')))['conversations'] as unknown as unknown[])).toHaveLength(0);
    expect(((await created(await as('/api/attachments')))['attachments'] as unknown as unknown[])).toHaveLength(0);
  });
});

describe('the data of a subscription is its own (INV-09)', () => {
  it('writes no key that does not start with the subscription', async () => {
    const { as, tables } = await world({ model: new ScriptedModel([answer('Hi')]) });
    const { project } = await created(await as('/api/projects', { method: 'POST', json: { name: 'P' } }));
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: { projectId: project!['id'] } }));
    await (await as(`/api/conversations/${conversation!['id']}/messages`, { method: 'POST', json: { text: 'Hi' } })).text();
    await as('/api/agents', { method: 'POST', json: { name: 'Editor', models: ['amazon.nova-lite'] } });
    await as('/api/attachments', { method: 'POST', json: { name: 'a.md', size: 10, projectId: project!['id'] } });
    const keys = [...tables.data.items.values()].map((item) => item.pk);
    expect(keys.length).toBeGreaterThan(5);
    for (const pk of keys) expect(pk.startsWith(`${SUBSCRIPTION_PREFIX}sub-ana-0001`)).toBe(true);
  });

  it('never shows one subscription the data of another', async () => {
    const { as } = await world({
      subscriptions: [subscriptionOf(), subscriptionOf({ id: 'sub-bia-0002', personId: 'person-bia', email: 'bia@example.com' })],
    });
    const { conversation } = await created(await as('/api/conversations', { method: 'POST', json: {} }));
    expect((await as(`/api/conversations/${conversation!['id']}`, {}, 'person-bia')).status).toBe(404);
    expect(((await created(await as('/api/conversations', {}, 'person-bia')))['conversations'] as unknown as unknown[])).toHaveLength(0);
    expect((await as(`/api/conversations/${conversation!['id']}`, { method: 'DELETE' }, 'person-bia')).status).toBe(404);
  });
});
