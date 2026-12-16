'use strict';

const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');
const emulatorEndpoint = process.env.AWS_EMULATOR_ENDPOINT;
const eventBridge = new EventBridgeClient({
  ...(emulatorEndpoint ? { endpoint: emulatorEndpoint, disableHostPrefix: true } : {}),
});

exports.handler = async (event) => {
  const entry = {
    EventBusName: process.env.EVENT_BUS_NAME,
    Source: 'workshops.app',
    DetailType: 'WORKSHOP_REMINDER',
    Time: new Date(),
    Detail: JSON.stringify({ ...event, reminderSentAt: new Date().toISOString() }),
  };
  const result = await eventBridge.send(new PutEventsCommand({ Entries: [entry] }));
  if (result.FailedEntryCount) throw new Error('No se pudo publicar el recordatorio del taller.');
  return { published: true, workshopId: event.workshopId };
};
