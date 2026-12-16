'use strict';

function validateWorkshop(input, { partial = false } = {}) {
  const fields = ['name', 'description', 'category', 'location', 'startAt', 'endAt'];
  if (!partial) {
    for (const field of fields) {
      if (typeof input[field] !== 'string' || !input[field].trim()) {
        const error = new Error(`El campo ${field} es obligatorio.`);
        error.statusCode = 400;
        throw error;
      }
    }
  }
  if (input.capacity !== undefined && (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 10000)) {
    const error = new Error('capacity debe ser un entero entre 1 y 10000.');
    error.statusCode = 400;
    throw error;
  }
  if (input.status !== undefined && !['scheduled', 'cancelled'].includes(input.status)) {
    const error = new Error('status debe ser scheduled o cancelled.');
    error.statusCode = 400;
    throw error;
  }
  if (input.startAt !== undefined && !Number.isFinite(Date.parse(input.startAt))) {
    const error = new Error('startAt debe ser una fecha válida.');
    error.statusCode = 400;
    throw error;
  }
  if (input.endAt !== undefined && !Number.isFinite(Date.parse(input.endAt))) {
    const error = new Error('endAt debe ser una fecha válida.');
    error.statusCode = 400;
    throw error;
  }
  if (input.startAt && input.endAt && Date.parse(input.endAt) <= Date.parse(input.startAt)) {
    const error = new Error('endAt debe ser posterior a startAt.');
    error.statusCode = 400;
    throw error;
  }
}

function normalizeRequestPath(path, stage) {
  const prefix = stage ? `/${stage}` : '';
  return prefix && path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
}

module.exports = { validateWorkshop, normalizeRequestPath };
