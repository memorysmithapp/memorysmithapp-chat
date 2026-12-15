/** The stacks of the app as one synth declares them, for the tests to read. */

import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { declareStacks } from '../stacks/index.js';
import cdk from '../cdk.json' with { type: 'json' };

/** A build of the frontend, as small as one: an entry document and one hashed asset. */
export function fakeDist(): string {
  const dist = mkdtempSync(join(tmpdir(), 'chat-dist-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html>');
  writeFileSync(join(dist, 'assets', 'index-abc123.js'), '');
  return dist;
}

export const context = cdk.context;

export function synth(options: { context?: Record<string, unknown>; dist?: string } = {}) {
  const app = new App({ context: { ...cdk.context, commit: 'abc1234', ...options.context } });
  const stacks = declareStacks(app, options.dist ? { dist: options.dist } : {});
  const of = (name: 'staging' | 'production') => ({
    data: Template.fromStack(stacks.environments[name].data),
    api: Template.fromStack(stacks.environments[name].api),
    hosting: Template.fromStack(stacks.environments[name].hosting),
    release: Template.fromStack(stacks.environments[name].release),
    delivery: Template.fromStack(stacks.environments[name].delivery),
    stackNames: Object.values(stacks.environments[name]).map((stack) => stack.stackName),
  });
  return {
    staging: of('staging'),
    production: of('production'),
    budgets: Template.fromStack(stacks.budgets),
    stacks,
  };
}
