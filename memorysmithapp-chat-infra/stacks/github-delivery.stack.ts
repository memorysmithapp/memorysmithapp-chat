/**
 * What lets GitHub Actions deliver an environment of the chat, with no AWS key
 * stored anywhere (ADR-005).
 *
 * A run asks GitHub for a token signed by its OIDC provider, which says which
 * repository and which GitHub environment the run is for, and exchanges it for
 * credentials of the role below, valid for the run. The role is assumed only by
 * a run of THIS repository in the GitHub environment of the same name: a branch,
 * a pull request, a fork or another repository never matches, and a run of
 * staging never gets the role of production.
 *
 * Each environment lives in an account of its own (ADR-021), and each has one
 * such stack, deployed to that account: it declares the account's GitHub OIDC
 * provider (an account has one per issuer) and the role of the environment. It
 * is deployed once, by hand, after `cdk bootstrap`, from a workstation with
 * credentials of that account, and never by a delivery, so no run can change
 * what it may do:
 *
 *   pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatStagingGithubDelivery
 *
 * What the role may do is what a delivery does: assume the roles `cdk
 * bootstrap` created, which deploy. Those roles can change anything in their
 * account and nothing in another, so what keeps a branch away from production
 * is who may assume each role, and which account it is in.
 */

import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';
import { GITHUB_ISSUER, type EnvironmentName, type Repository } from '../config/environment.js';

export interface GithubDeliveryStackProps extends StackProps {
  readonly repository: Repository;
  /** The environment whose account this stack is deployed to, and whose role it declares. */
  readonly environment: EnvironmentName;
}

export class GithubDeliveryStack extends Stack {
  readonly role: iam.Role;

  constructor(scope: Construct, id: string, props: GithubDeliveryStackProps) {
    super(scope, id, props);
    const { repository, environment } = props;

    const provider = new iam.OidcProviderNative(this, 'GithubProvider', {
      url: `https://${GITHUB_ISSUER}`,
      clientIds: ['sts.amazonaws.com'],
    });

    this.role = new iam.Role(this, 'Role', {
      roleName: `memorysmith-chat-github-${environment}`,
      description: `Assumed by GitHub Actions of ${repository.name} in its ${environment} environment.`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: {
          [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com',
          // The repository AND the GitHub environment.
          [`${GITHUB_ISSUER}:sub`]: `${repository.subject}:environment:${environment}`,
        },
      }),
    });
    this.role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    );
    // The value of the variable AWS_ROLE_ARN of the GitHub environment of the same name.
    new CfnOutput(this, 'RoleArn', { value: this.role.roleArn });
  }
}
