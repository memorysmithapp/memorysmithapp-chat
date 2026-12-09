/** The table port on DynamoDB, the only module of the API that talks to it. */

import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  paginateQuery,
  paginateScan,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { Item, Table } from './table.js';

let shared: DynamoDBDocumentClient | undefined;

function client(): DynamoDBDocumentClient {
  shared ??= DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });
  return shared;
}

export class DynamoTable implements Table {
  constructor(private readonly name: string, private readonly documents: DynamoDBDocumentClient = client()) {}

  async get(pk: string, sk: string) {
    const { Item: item } = await this.documents.send(new GetCommand({ TableName: this.name, Key: { pk, sk }, ConsistentRead: true }));
    return item as Item | undefined;
  }

  async put(item: Item) {
    await this.documents.send(new PutCommand({ TableName: this.name, Item: item }));
  }

  async delete(pk: string, sk: string) {
    await this.documents.send(new DeleteCommand({ TableName: this.name, Key: { pk, sk } }));
  }

  async query(pk: string, prefix?: string) {
    const items: Item[] = [];
    const pages = paginateQuery(
      { client: this.documents },
      {
        TableName: this.name,
        ...(prefix === undefined
          ? { KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk } }
          : { KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)', ExpressionAttributeValues: { ':pk': pk, ':prefix': prefix } }),
        ConsistentRead: true,
      },
    );
    for await (const page of pages) items.push(...((page.Items ?? []) as Item[]));
    return items;
  }

  async add(pk: string, sk: string, deltas: Readonly<Record<string, number>>, ceiling?: { attribute: string; max: number }) {
    const names: Record<string, string> = {};
    const values: Record<string, number> = {};
    const parts = Object.entries(deltas).map(([attribute, delta], index) => {
      names[`#a${index}`] = attribute;
      values[`:d${index}`] = delta;
      return `#a${index} :d${index}`;
    });
    let condition: string | undefined;
    if (ceiling) {
      const delta = deltas[ceiling.attribute] ?? 0;
      if (delta > ceiling.max) return false;
      names['#c'] = ceiling.attribute;
      values[':limit'] = ceiling.max - delta;
      condition = 'attribute_not_exists(#c) OR #c <= :limit';
    }
    try {
      await this.documents.send(
        new UpdateCommand({
          TableName: this.name,
          Key: { pk, sk },
          UpdateExpression: `ADD ${parts.join(', ')}`,
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ...(condition ? { ConditionExpression: condition } : {}),
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async scan() {
    const items: Item[] = [];
    for await (const page of paginateScan({ client: this.documents }, { TableName: this.name })) {
      items.push(...((page.Items ?? []) as Item[]));
    }
    return items;
  }
}
