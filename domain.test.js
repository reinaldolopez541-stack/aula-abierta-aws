'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateWorkshop, normalizeRequestPath } = require('./domain');

const workshop = {
  name: 'Introducción a AWS',
  description: 'Conceptos prácticos de computación en la nube.',
  category: 'Tecnología',
  location: 'Ciudad de Panamá',
  startAt: '2027-01-10T14:00:00.000Z',
  endAt: '2027-01-10T18:00:00.000Z',
  capacity: 24,
};

test('accepts a complete workshop with valid dates and capacity', () => {
  assert.doesNotThrow(() => validateWorkshop(workshop));
});

test('rejects a missing required field', () => {
  assert.throws(() => validateWorkshop({ ...workshop, name: ' ' }), { statusCode: 400 });
});

test('rejects a non-integer or out-of-range capacity', () => {
  assert.throws(() => validateWorkshop({ ...workshop, capacity: 0 }), { statusCode: 400 });
  assert.throws(() => validateWorkshop({ ...workshop, capacity: 2.5 }), { statusCode: 400 });
});

test('rejects invalid or reversed date ranges', () => {
  assert.throws(() => validateWorkshop({ ...workshop, startAt: 'not-a-date' }), { statusCode: 400 });
  assert.throws(() => validateWorkshop({ ...workshop, endAt: workshop.startAt }), { statusCode: 400 });
  assert.throws(() => validateWorkshop({ status: 'archived' }, { partial: true }), { statusCode: 400 });
});

test('allows partial updates but validates provided fields', () => {
  assert.doesNotThrow(() => validateWorkshop({ name: 'Nuevo nombre' }, { partial: true }));
  assert.throws(() => validateWorkshop({ capacity: 10001 }, { partial: true }), { statusCode: 400 });
});

test('removes the API Gateway stage prefix before route matching', () => {
  assert.equal(normalizeRequestPath('/dev/api/workshops', 'dev'), '/api/workshops');
  assert.equal(normalizeRequestPath('/api/workshops', undefined), '/api/workshops');
});
