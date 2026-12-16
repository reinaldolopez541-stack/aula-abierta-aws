'use strict';

if (process.env.AWS_EMULATOR_ENDPOINT !== 'https://127.0.0.1:9297') {
  throw new Error('Seguridad: esta demo solo se ejecuta cuando AWS_EMULATOR_ENDPOINT apunta al emulador local.');
}

const { handler } = require('../backend/app');

async function main() {
  const eventBase = {
    requestContext: {
      stage: 'dev',
      authorizer: { claims: { sub: 'demo-admin-001', email: 'admin@demo.local', 'cognito:groups': ['admins'] } },
    },
    queryStringParameters: {},
  };

  const created = await handler({
    ...eventBase,
    httpMethod: 'POST',
    path: '/dev/api/workshops',
    body: JSON.stringify({
      name: 'Introducción a AWS serverless (demo local)',
      description: 'Taller de prueba almacenado en DynamoDB emulado.',
      category: 'cloud',
      location: 'Laboratorio local',
      startAt: '2030-06-10T14:00:00.000Z',
      endAt: '2030-06-10T16:00:00.000Z',
      capacity: 25,
    }),
  });
  console.log('Respuesta de creación:', created.statusCode, created.body);
  if (created.statusCode !== 201) throw new Error('La creación del taller falló.');

  const listed = await handler({ ...eventBase, httpMethod: 'GET', path: '/dev/api/workshops' });
  const results = JSON.parse(listed.body);
  console.log('Talleres leídos desde DynamoDB emulado:', JSON.stringify(results.items, null, 2));
  if (listed.statusCode !== 200 || !results.items?.some((item) => item.id === JSON.parse(created.body).id)) {
    throw new Error('No se encontró el taller recién creado.');
  }
  console.log('Demo correcta: el backend guardó, consultó y publicó un evento en AWS Emulator.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
