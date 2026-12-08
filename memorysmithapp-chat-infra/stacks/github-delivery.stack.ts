/**
 * What lets GitHub Actions deliver the chat, with no AWS key stored anywhere
 * (ADR-005).
 *
 * A run asks GitHub for a token signed by its OIDC provider, which says which
 * repository and which GitHub environment the run is for, and exchanges it for
 * credentials of one of the roles below, valid for the run. Each role is
 * assumed only by a run of THIS repository in the GitHub environment of the
 * same name: a branch, a pull request, a fork or another repository never
 * matches, and a run of staging never gets the role of production.
 *
 * The account has one OIDC provider per issuer, and the application's stack
 * `MemorysmithGithubDelivery` declares it; this stack only trusts it. It is
 * deployed once, by hand, from a workstation with administrator credentials,
 * and never by a delivery, so no run can change what it may do:
 *
 *   pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatGithubDelivery
 *
 * What a role may do is what a delivery does: assume the roles `cdk bootstrap`
 * created, which deploy. Those roles can change anything in the account, so
 * what keeps a branch away from production is who may assume each role.
 */

import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';
import { ENVIRONMENT_NAMES, GITHUB_ISSUER, type Repository } from '../config/environment.js';

export interface GithubDeliveryStackProps extends StackProps {
  readonly repository: Repository;
}

export class GithubDeliveryStack extends Stack {
  constructor(scope: Construct, id: string, props: GithubDeliveryStackProps) {
    super(scope, id, props);
    const { repository } = props;

    const provider = iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
      this,
      'GithubProvider',
      `arn:${this.partition}:iam::${this.account}:oidc-provider/${GITHUB_ISSUER}`,
    );

    for (const environment of ENVIRONMENT_NAMES) {
      const title = `${environment[0]!.toUpperCase()}${environment.slice(1)}`;
      const role = new iam.Role(this, `${title}Role`, {
        roleName: `memorysmith-chat-github-${environment}`,
        description: `Assumed by GitHub Actions of ${repository.name} in its ${environment} environment.`,
        maxSessionDuration: Duration.hours(1),
        assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
          StringEquals: {
            [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com',
            // The repository AND the GitHub environment.
            [`${GITHUB_ISSUER}:sub`]: `${repository.subject}:environment:${environment}`,
          },
        }),
      });
      role.addToPolicy(
        new iam.PolicyStatement({
          actions: ['sts:AssumeRole'],
          resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*`],
        }),
      );
      // The value of the variable AWS_ROLE_ARN of the GitHub environment of the same name.
      new CfnOutput(this, `${title}RoleArn`, { value: role.roleArn });
    }
  }
}
