/**
 * The entry point of the function. Its URL invokes it in RESPONSE_STREAM mode
 * (ADR-004), so the answer is streamed through `streamHandle`: the routes that
 * stream a model's answer will need nothing else.
 */

import { streamHandle } from 'hono/aws-lambda';
import { appOf } from './app.js';
import { settingsOf } from './settings.js';

export const handler = streamHandle(appOf(settingsOf(process.env)));
