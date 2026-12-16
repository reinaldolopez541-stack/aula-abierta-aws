'use strict';

if (process.env.AWS_EMULATOR_ENDPOINT !== 'https://127.0.0.1:9297') {
  throw new Error('Seguridad: el script solo crea recursos cuando el endpoint apunta al emulador local.');
}

const { CreateTableCommand, DynamoDBClient, DescribeTableCommand } = require('@aws-sdk/client-dynamodb');
const { CreateEventBusCommand, EventBridgeClient } = require('@aws-sdk/client-eventbridge');
const config = { endpoint: process.env.AWS_EMULATOR_ENDPOINT, disableHostPrefix: true };
const dynamodb = new DynamoDBClient(config);
const eventBridge = new EventBridgeClient(config);

async function main() {
  try {
    await dynamodb.send(new CreateTableCommand({
      TableName: 'workshops-dev', BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' }, { AttributeName: 'SK', AttributeType: 'S' },
        { AttributeName: 'GSI1PK', AttributeType: 'S' }, { AttributeName: 'GSI1SK', AttributeType: 'S' },
        { AttributeName: 'GSI2PK', AttributeType: 'S' }, { AttributeName: 'GSI2SK', AttributeType: 'S' },
      ],
      KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
      GlobalSecondaryIndexes: [
        { IndexName: 'GSI1', KeySchema: [{ AttributeName: 'GSI1PK', KeyType: 'HASH' }, { AttributeName: 'GSI1SK', KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' } },
        { IndexName: 'GSI2', KeySchema: [{ AttributeName: 'GSI2PK', KeyType: 'HASH' }, { AttributeName: 'GSI2SK', KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' } },
      ],
    }));
    console.log('DynamoDB: tabla workshops-dev creada.');
  } catch (error) {
    if (error.name !== 'ResourceInUseException') throw error;
    await dynamodb.send(new DescribeTableCommand({ TableName: 'workshops-dev' }));
    console.log('DynamoDB: la tabla workshops-dev ya existía.');
  }

  try {
    const result = await eventBridge.send(new CreateEventBusCommand({ Name: 'workshops-dev' }));
    console.log(`EventBridge: bus workshops-dev creado (${result.EventBusArn}).`);
  } catch (error) {
    if (error.name !== 'ResourceAlreadyExistsException') throw error;
    console.log('EventBridge: el bus workshops-dev ya existía.');
  }
}

main().catch((error) => {
  console.error('No se pudieron preparar los recursos:', error.name, error.message);
  process.exitCode = 1;
}).finally(async () => {
  await Promise.all([dynamodb.destroy(), eventBridge.destroy()]);
});
