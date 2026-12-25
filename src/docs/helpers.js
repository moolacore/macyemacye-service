// Short forms for writing the API docs.
export const message = (example) => ({
  type: 'object',
  properties: { success: { type: 'boolean', example: false }, message: { type: 'string', example } },
});
export const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });
export const text = (example, extra = {}) => ({ type: 'string', nullable: true, example, ...extra });
export const serverError = json('Something failed on the server', message('Something went wrong. Please try again.'));

export const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
export const obj = (properties, extra = {}) => ({ type: 'object', properties, ...extra });
export const list = (items) => ({ type: 'array', items });
export const str = (example, description) => ({ type: 'string', example, ...(description && { description }) });
export const int = (example, description) => ({ type: 'integer', example, ...(description && { description }) });
export const money = (example, description = 'RWF') => ({ type: 'number', example, description });
export const bool = (example, description) => ({ type: 'boolean', example, ...(description && { description }) });
export const oneOf = (values, description) => ({ type: 'string', enum: values, ...(description && { description }) });
export const day = (example, description) => ({ type: 'string', format: 'date', example, ...(description && { description }) });
export const time = (description = 'UTC') => ({ type: 'string', format: 'date-time', example: '2026-12-03T08:15:30.250Z', description });
export const orNull = (schema) => ({ ...schema, nullable: true });
export const ok = (data, description = 'OK') => json(description, obj({ success: bool(true), data }));
