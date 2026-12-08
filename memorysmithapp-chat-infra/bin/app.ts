/**
 * The CDK app of the chat: both environments, staging and production, and the
 * two stacks of the account, in the account and the region of MemorySmith.
 *
 * A delivery of an environment deploys its API, its hosting and its release,
 * by name; the delivery roles and the budgets are deployed by hand, never by a
 * delivery (see their stacks). Every stack is declared on every synth, so a
 * synth needs no argument.
 */

import { App } from 'aws-cdk-lib';
import { declareStacks } from '../stacks/index.js';

const app = new App();
declareStacks(app);
