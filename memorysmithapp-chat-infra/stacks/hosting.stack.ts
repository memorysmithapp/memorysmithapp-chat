/**
 * Where an environment answers: the bucket of the page, the distribution, its
 * certificate and its records, and nothing that is published into them, which
 * is the release stack's.
 *
 * One host serves both the page and the API (ADR-004): `/api/*` goes to the
 * function URL of the API stack, signed with an Origin Access Control and never
 * cached; everything else to the private bucket, a path with no extension
 * answered with `index.html`. The records are written in the zone cdk.json
 * names for the environment, as records of this stack: in staging the chat's
 * own zone, `chat.stg.memorysmith.app`, in its own account (ADR-021), so a
 * delivery of the chat changes no record of MemorySmith's.
 */

import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  HttpVersion,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { FunctionUrlOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import type { IFunctionUrl } from 'aws-cdk-lib/aws-lambda';
import { AaaaRecord, ARecord, HostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';
import type { ChatEnvironment } from '../config/environment.js';
import { autoDeleteLogGroup } from '../constructs/log-groups.js';

export interface HostingStackProps extends StackProps {
  readonly environment: ChatEnvironment;
  readonly apiUrl: IFunctionUrl;
}

export class HostingStack extends Stack {
  readonly bucket: Bucket;
  readonly distribution: Distribution;

  constructor(scope: Construct, id: string, props: HostingStackProps) {
    super(scope, id, props);
    const { environment } = props;

    const zone = HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      zoneName: environment.hostedZoneName,
      hostedZoneId: environment.hostedZoneId,
    });
    const certificate = new Certificate(this, 'Certificate', {
      domainName: environment.domainName,
      validation: CertificateValidation.fromDns(zone),
    });

    const bucket = new Bucket(this, 'PageBucket', {
      encryption: BucketEncryption.S3_MANAGED,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      // Nothing in it is kept: every release publishes the whole page again.
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    autoDeleteLogGroup(this, bucket);

    /**
     * A path with no extension is a page of the single-page app, and is
     * answered with index.html, so a deep link keeps working on a hard refresh.
     * It runs on the default behavior only, never on `/api/*`.
     */
    const rewrite = new CloudFrontFunction(this, 'SpaRewrite', {
      code: FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  if (!request.uri.includes('.')) request.uri = '/index.html';
  return request;
}
`),
    });

    const distribution = new Distribution(this, 'Distribution', {
      comment: `MemorySmith Chat, ${environment.name}`,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
        compress: true,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [{ function: rewrite, eventType: FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: FunctionUrlOrigin.withOriginAccessControl(props.apiUrl),
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: AllowedMethods.ALLOW_ALL,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          // Everything the viewer sent but its Host, which the function URL must receive as its own.
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
      defaultRootObject: 'index.html',
      domainNames: [environment.domainName],
      certificate,
      httpVersion: HttpVersion.HTTP2_AND_3,
      priceClass: PriceClass.PRICE_CLASS_100,
    });

    const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
    new ARecord(this, 'Record', { zone, recordName: environment.domainName, target });
    new AaaaRecord(this, 'RecordIpv6', { zone, recordName: environment.domainName, target });

    // Where the environment answers, read by the smoke of a delivery.
    new CfnOutput(this, 'ChatUrl', { value: `https://${environment.domainName}` });
    new CfnOutput(this, 'DistributionUrl', { value: `https://${distribution.distributionDomainName}` });

    this.bucket = bucket;
    this.distribution = distribution;
  }
}
