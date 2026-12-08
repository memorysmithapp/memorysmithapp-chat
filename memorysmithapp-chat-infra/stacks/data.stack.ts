/**
 * What an environment keeps: the sessions of the people signed in, the chat
 * subscriptions, the data of each subscription, and the bytes of attachments
 * (ADR-008). Its own stack, so a change to the API never replaces what is
 * kept; in production it is retained even when the stack is deleted.
 *
 * Every key of the data table, and every object of the bucket, starts with
 * the subscription (INV-09). The browser sends attachments straight to the
 * bucket, with a presigned POST the API signs after taking the room for them.
 */

import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table, type TableProps } from 'aws-cdk-lib/aws-dynamodb';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';
import type { ChatEnvironment } from '../config/environment.js';
import { autoDeleteLogGroup } from '../constructs/log-groups.js';

export interface DataStackProps extends StackProps {
  readonly environment: ChatEnvironment;
}

export class DataStack extends Stack {
  readonly sessions: Table;
  readonly subscriptions: Table;
  readonly data: Table;
  readonly attachments: Bucket;

  constructor(scope: Construct, id: string, props: DataStackProps) {
    super(scope, id, props);
    const { environment } = props;
    const production = environment.name === 'production';
    // Production keeps what people wrote; staging is rebuilt and loses it.
    const kept = production ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;

    const table = (tableId: string, extra: Partial<TableProps> = {}) =>
      new Table(this, tableId, {
        partitionKey: { name: 'pk', type: AttributeType.STRING },
        sortKey: { name: 'sk', type: AttributeType.STRING },
        billingMode: BillingMode.PAY_PER_REQUEST,
        removalPolicy: kept,
        deletionProtection: production,
        ...extra,
      });

    // A session is worth nothing once it ends: none is kept, in any environment.
    this.sessions = table('Sessions', { timeToLiveAttribute: 'expiresAt', removalPolicy: RemovalPolicy.DESTROY, deletionProtection: false });
    this.subscriptions = table('Subscriptions', { pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: production } });
    this.data = table('Data', {
      timeToLiveAttribute: 'expiresAt',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: production },
    });

    this.attachments = new Bucket(this, 'Attachments', {
      encryption: BucketEncryption.S3_MANAGED,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: kept,
      autoDeleteObjects: !production,
      cors: [
        {
          allowedOrigins: [`https://${environment.domainName}`],
          allowedMethods: [HttpMethods.POST],
          allowedHeaders: ['*'],
          maxAge: 3600,
        },
      ],
      lifecycleRules: [{ abortIncompleteMultipartUploadAfter: Duration.days(1) }],
    });
    if (!production) autoDeleteLogGroup(this, this.attachments);

    // Read by `pnpm tools`, which finds an environment's resources here and nowhere else.
    new CfnOutput(this, 'SessionsTable', { value: this.sessions.tableName });
    new CfnOutput(this, 'SubscriptionsTable', { value: this.subscriptions.tableName });
    new CfnOutput(this, 'DataTable', { value: this.data.tableName });
    new CfnOutput(this, 'AttachmentsBucket', { value: this.attachments.bucketName });
    new CfnOutput(this, 'MemorySmithUserPoolId', { value: environment.memorysmithUserPoolId });
  }
}
