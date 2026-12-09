/**
 * The entry point of the function, and the one place the real adapters are
 * wired. Its URL invokes it in RESPONSE_STREAM mode (ADR-004), so the answer
 * of a model is streamed through `streamHandle` as it is written.
 */

import { streamHandle } from 'hono/aws-lambda';
import { appOf } from './app.js';
import { tokenEndpointOf } from './auth/client.js';
import { Sessions } from './auth/sessions.js';
import { profilesOf } from './auth/profile.js';
import { tokenVerifierOf } from './auth/tokens.js';
import { bedrockModelOf } from './bedrock/model.js';
import { mcpOf } from './mcp/client.js';
import { SubscriptionData } from './store/data.js';
import { DynamoTable } from './store/dynamo.js';
import { s3ObjectsOf } from './store/objects.js';
import { Subscriptions } from './store/subscriptions.js';
import { settingsOf } from './settings.js';

const settings = settingsOf(process.env);
const data = new DynamoTable(settings.dataTable);

export const handler = streamHandle(
  appOf(settings, {
    sessions: new Sessions(new DynamoTable(settings.sessionsTable)),
    verifier: tokenVerifierOf(settings.tokenIssuer, settings.tokenClientId),
    tokens: tokenEndpointOf(settings.memorysmithMcp, settings.chatOrigin),
    subscriptions: new Subscriptions(new DynamoTable(settings.subscriptionsTable)),
    dataOf: (subscriptionId) => new SubscriptionData(data, subscriptionId),
    objects: s3ObjectsOf(settings.attachmentsBucket),
    model: bedrockModelOf({ id: settings.guardrailId, version: settings.guardrailVersion }),
    mcp: mcpOf(settings.memorysmithMcp),
    profiles: profilesOf(settings.memorysmithApi),
  }),
);
