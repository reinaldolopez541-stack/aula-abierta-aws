'use strict';

const { randomUUID } = require('node:crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} = require('@aws-sdk/lib-dynamodb');
const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');
const { SchedulerClient, CreateScheduleCommand, UpdateScheduleCommand, DeleteScheduleCommand } = require('@aws-sdk/client-scheduler');
const { validateWorkshop } = require('./domain');
const { normalizeRequestPath } = require('./domain');

// AWS_EMULATOR_ENDPOINT is set only by the local emulator workflow. When it is
// absent, the SDK keeps its normal AWS endpoint resolution for real deployments.
const emulatorEndpoint = process.env.AWS_EMULATOR_ENDPOINT;
const awsClientConfig = {
  ...(emulatorEndpoint ? { endpoint: emulatorEndpoint, disableHostPrefix: true } : {}),
};

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient(awsClientConfig), {
  marshallOptions: { removeUndefinedValues: true },
});
const eventBridge = new EventBridgeClient(awsClientConfig);
const scheduler = new SchedulerClient(awsClientConfig);
const TABLE_NAME = process.env.TABLE_NAME;
const EVENT_BUS_NAME = process.env.EVENT_BUS_NAME;

const response = (statusCode, body, extraHeaders = {}) => ({
  statusCode,
  headers: {
    'content-type': statusCode >= 400 ? 'application/problem+json; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': process.env.ALLOWED_ORIGIN || 'null',
    'access-control-allow-headers': 'Content-Type,Authorization',
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    ...extraHeaders,
  },
  body: body === undefined ? '' : JSON.stringify(body),
});

function claimsFor(event) {
  return event.requestContext?.authorizer?.claims || {};
}

function isAdmin(event) {
  const groups = claimsFor(event)['cognito:groups'];
  return (Array.isArray(groups) ? groups : String(groups || '').split(',')).includes('admins');
}

function userIdFor(event) {
  return claimsFor(event).sub;
}

function parseBody(event) {
  try {
    return JSON.parse(event.body || '{}');
  } catch {
    const error = new Error('El cuerpo de la solicitud debe ser JSON válido.');
    error.statusCode = 400;
    throw error;
  }
}

async function publish(type, detail) {
  const result = await eventBridge.send(new PutEventsCommand({
    Entries: [{
      EventBusName: EVENT_BUS_NAME,
      Source: 'workshops.app',
      DetailType: type,
      Time: new Date(),
      Detail: JSON.stringify(detail),
    }],
  }));
  if (result.FailedEntryCount) throw new Error('No se pudo publicar el evento del taller.');
}

function reminderName(workshopId) {
  return `workshops-${process.env.STAGE}-${workshopId}`;
}

async function removeReminder(workshopId) {
  try {
    await scheduler.send(new DeleteScheduleCommand({ Name: reminderName(workshopId) }));
  } catch (error) {
    if (error.name !== 'ResourceNotFoundException') throw error;
  }
}

async function scheduleReminder(workshop) {
  const reminderAt = Date.parse(workshop.startAt) - 24 * 60 * 60 * 1000;
  if (!Number.isFinite(reminderAt) || reminderAt <= Date.now()) {
    await removeReminder(workshop.id);
    return;
  }
  const commandInput = {
    Name: reminderName(workshop.id),
    Description: `Reminder for workshop ${workshop.id}`,
    ScheduleExpression: `at(${new Date(reminderAt).toISOString().slice(0, 19)})`,
    ScheduleExpressionTimezone: 'UTC',
    FlexibleTimeWindow: { Mode: 'OFF' },
    ActionAfterCompletion: 'DELETE',
    Target: {
      Arn: process.env.REMINDER_FUNCTION_ARN,
      RoleArn: process.env.REMINDER_ROLE_ARN,
      Input: JSON.stringify({ workshopId: workshop.id, name: workshop.name, startAt: workshop.startAt }),
    },
  };
  try {
    await scheduler.send(new CreateScheduleCommand(commandInput));
  } catch (error) {
    if (error.name !== 'ConflictException') throw error;
    await scheduler.send(new UpdateScheduleCommand(commandInput));
  }
}

async function listWorkshops(event) {
  const limit = Math.min(Math.max(Number(event.queryStringParameters?.limit || 20), 1), 50);
  const category = event.queryStringParameters?.category;
  const startKey = event.queryStringParameters?.nextToken
    ? JSON.parse(Buffer.from(event.queryStringParameters.nextToken, 'base64url').toString('utf8'))
    : undefined;
  const result = await ddb.send(new QueryCommand({
    TableName: TABLE_NAME,
    IndexName: category ? 'GSI2' : 'GSI1',
    KeyConditionExpression: category ? 'GSI2PK = :pk' : 'GSI1PK = :pk',
    ExpressionAttributeValues: { ':pk': category ? `CATEGORY#${category}` : 'WORKSHOP#ALL' },
    ScanIndexForward: true,
    Limit: limit,
    ExclusiveStartKey: startKey,
  }));
  return response(200, {
    items: (result.Items || []).filter((item) => item.SK === 'META' && item.status !== 'cancelled'),
    nextToken: result.LastEvaluatedKey
      ? Buffer.from(JSON.stringify(result.LastEvaluatedKey)).toString('base64url')
      : null,
  }, { 'cache-control': 'public, max-age=30' });
}

async function getWorkshop(id) {
  const result = await ddb.send(new GetCommand({
    TableName: TABLE_NAME,
    Key: { PK: `WORKSHOP#${id}`, SK: 'META' },
  }));
  if (!result.Item || result.Item.status === 'cancelled') return response(404, { error: 'Taller no encontrado.' });
  return response(200, result.Item, { 'cache-control': 'public, max-age=30' });
}

async function createWorkshop(event) {
  if (!isAdmin(event)) return response(403, { error: 'Se requiere el rol de administrador.' });
  const input = parseBody(event);
  validateWorkshop(input);
  const now = new Date().toISOString();
  const item = {
    PK: `WORKSHOP#${randomUUID()}`,
    SK: 'META',
    GSI1PK: 'WORKSHOP#ALL',
    GSI1SK: input.startAt,
    GSI2PK: `CATEGORY#${input.category}`,
    GSI2SK: input.startAt,
    name: input.name.trim(),
    description: input.description.trim(),
    category: input.category.trim(),
    location: input.location.trim(),
    startAt: input.startAt,
    endAt: input.endAt,
    capacity: input.capacity || 30,
    registeredCount: 0,
    status: 'scheduled',
    createdAt: now,
    updatedAt: now,
  };
  item.id = item.PK.slice('WORKSHOP#'.length);
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: item, ConditionExpression: 'attribute_not_exists(PK)' }));
  await publish('WORKSHOP_CREATED', { workshopId: item.id, name: item.name, startAt: item.startAt });
  try { await scheduleReminder(item); } catch (error) { console.error(JSON.stringify({ level: 'ERROR', message: 'Reminder schedule failed', workshopId: item.id, error: error.message })); }
  return response(201, item);
}

async function updateWorkshop(event, id) {
  if (!isAdmin(event)) return response(403, { error: 'Se requiere el rol de administrador.' });
  const input = parseBody(event);
  validateWorkshop(input, { partial: true });
  const existing = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: `WORKSHOP#${id}`, SK: 'META' } }));
  if (!existing.Item) return response(404, { error: 'Taller no encontrado.' });
  validateWorkshop({ ...existing.Item, ...input }, { partial: true });
  const allowed = ['name', 'description', 'category', 'location', 'startAt', 'endAt', 'capacity', 'status'];
  const values = Object.entries(input).filter(([key]) => allowed.includes(key));
  if (!values.length) return response(400, { error: 'No se proporcionaron campos editables.' });
  const names = { '#updatedAt': 'updatedAt' };
  const expressionValues = { ':updatedAt': new Date().toISOString() };
  const assignments = ['#updatedAt = :updatedAt'];
  values.forEach(([key, value], index) => {
    names[`#f${index}`] = key;
    expressionValues[`:v${index}`] = typeof value === 'string' ? value.trim() : value;
    assignments.push(`#f${index} = :v${index}`);
    if (key === 'startAt') {
      assignments.push('GSI1SK = :v' + index, 'GSI2SK = :v' + index);
    }
    if (key === 'category') assignments.push('GSI2PK = :categoryPk');
  });
  if (input.category) expressionValues[':categoryPk'] = `CATEGORY#${input.category}`;
  const result = await ddb.send(new UpdateCommand({
    TableName: TABLE_NAME,
    Key: { PK: `WORKSHOP#${id}`, SK: 'META' },
    UpdateExpression: `SET ${assignments.join(', ')}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: expressionValues,
    ConditionExpression: 'attribute_exists(PK)',
    ReturnValues: 'ALL_NEW',
  }));
  const item = result.Attributes;
  await publish(input.status === 'cancelled' ? 'WORKSHOP_CANCELLED' : 'WORKSHOP_UPDATED', { workshopId: id, name: item.name });
  try {
    if (item.status === 'cancelled') await removeReminder(id);
    else await scheduleReminder(item);
  } catch (error) { console.error(JSON.stringify({ level: 'ERROR', message: 'Reminder schedule update failed', workshopId: id, error: error.message })); }
  return response(200, item);
}

async function deleteWorkshop(event, id) {
  return updateWorkshop({ ...event, body: JSON.stringify({ status: 'cancelled' }) }, id);
}

async function registerStudent(event, id) {
  const userId = userIdFor(event);
  if (!userId) return response(401, { error: 'Inicia sesión para inscribirte.' });
  const workshopKey = { PK: `WORKSHOP#${id}`, SK: 'META' };
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: workshopKey }));
  const workshop = result.Item;
  if (!workshop || workshop.status !== 'scheduled') return response(404, { error: 'El taller no está disponible.' });
  if (workshop.registeredCount >= workshop.capacity) return response(409, { error: 'El taller alcanzó su capacidad.' });
  const registration = {
    PK: workshopKey.PK,
    SK: `REG#USER#${userId}`,
    userId,
    registeredAt: new Date().toISOString(),
    workshopId: id,
  };
  try {
    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLE_NAME,
            Item: registration,
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: workshopKey,
            UpdateExpression: 'SET registeredCount = if_not_exists(registeredCount, :zero) + :one',
            ConditionExpression: 'status = :scheduled AND registeredCount < capacity',
            ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':scheduled': 'scheduled' },
          },
        },
      ],
    }));
  } catch (error) {
    if (error.name === 'TransactionCanceledException') {
      return response(409, { error: 'Ya tienes una inscripción o el taller se llenó.' });
    }
    throw error;
  }
  await publish('STUDENT_REGISTERED', { workshopId: id, userId, email: claimsFor(event).email });
  return response(201, { message: 'Inscripción confirmada.', workshopId: id, registeredAt: registration.registeredAt });
}

exports.handler = async (event) => {
  try {
    const method = event.httpMethod;
    const path = normalizeRequestPath(event.path || '', event.requestContext?.stage || process.env.STAGE);
    if (method === 'OPTIONS') return response(204);
    if (method === 'GET' && path === '/api/workshops') return await listWorkshops(event);
    if (method === 'POST' && path === '/api/workshops') return await createWorkshop(event);
    const match = path.match(/^\/api\/workshops\/([^/]+)(?:\/(register))?$/);
    if (!match) return response(404, { error: 'Ruta no encontrada.' });
    const [, id, action] = match;
    if (method === 'GET' && !action) return await getWorkshop(id);
    if (method === 'POST' && action === 'register') return await registerStudent(event, id);
    if (method === 'PUT' && !action) return await updateWorkshop(event, id);
    if (method === 'DELETE' && !action) return await deleteWorkshop(event, id);
    return response(405, { error: 'Método no permitido.' }, { allow: 'GET,POST,PUT,DELETE,OPTIONS' });
  } catch (error) {
    console.error(JSON.stringify({ level: 'ERROR', message: error.message, stack: error.stack }));
    return response(error.statusCode || 500, {
      title: error.statusCode ? 'Solicitud no válida' : 'Error interno',
      status: error.statusCode || 500,
      error: error.statusCode ? error.message : 'Ocurrió un error interno.',
      type: 'about:blank',
    });
  }
};
