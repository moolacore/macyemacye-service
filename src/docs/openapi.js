import { adminPaths, adminSchemas, adminTags } from './admin.js';
import { json, message, serverError, text } from './helpers.js';
import { thirdPartyPaths, thirdPartySchemas, thirdPartyTags } from './thirdParty.js';

const authErrors = {
  401: json('No login token. A direct call also returns 401 for a bad or expired token', message('Authentication required')),
  403: json('The login has no valid DDIN agent ID', message('Your account has no DDIN agent ID.')),
  429: json('Through the API gateway only: bad or expired token', message('Your session has expired. Please log in again to continue.')),
};

const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Macye Macye Service API',
    version: '1.0.0',
    description: [
      'Connects Moola to Intelligra device financing.',
      '',
      '- **To try the agent endpoints:** log in with `POST /v1/agency/auth/login` on the gateway, then press **Authorize** and paste the `accessToken` in BearerAuth.',
      '- **To try the admin endpoints:** use `POST /api/macyemacye-admin/auth/login` below, then paste the `token` in DashboardAuth.',
      '- **This is not a sandbox:** requests you send from this page change real data.',
      '- **Amounts** are in RWF, times are in UTC, and days and months are counted in Kigali time.',
      "- **Agent ID:** always read from the login token, so an agent cannot ask for another agent's data.",
      '- **Through the gateway:** replace `/api` with `/v1`.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Health', description: 'Service check' },
    { name: 'Macye Macye', description: 'Agent sign-in and sales' },
    ...adminTags,
    ...thirdPartyTags,
  ],
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'accessToken from POST /v1/agency/auth/login' },
      ThirdPartyKey: { type: 'apiKey', in: 'header', name: 'X-Phone-Signature', description: 'We sign each call with the secret the third party gives us (NOTIFICATION_KEY). It does not open this service' },
      DashboardAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'token from POST /api/macyemacye-admin/auth/login. Lasts 8 hours' },
    },
    schemas: {
      ...adminSchemas,
      ...thirdPartySchemas,
      MacyeSignIn: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['typed', 'signed'],
            example: 'typed',
            description: 'typed: post `user_id` (the userId below) to the url. signed: open the url; it works for 5 minutes.',
          },
          userId: { type: 'integer', example: 7, description: 'DDIN agent ID' },
          url: { type: 'string', example: 'https://ddin-gateway.intelligra.io/ddin/authenticate?k=<access key>' },
          flowId: { type: 'string', format: 'uuid', description: 'Send with each app step so all steps of this sign-in are kept together' },
        },
      },
      MacyeSale: {
        type: 'object',
        properties: {
          id: { type: 'integer', example: 1 },
          msisdn: text('250780000001', { description: 'Customer phone number' }),
          firstName: text('TEST'),
          lastName: text('CUSTOMER ONE'),
          onboardDate: text('2026-12-03T08:15:30.250Z', { format: 'date-time', description: 'Sale time, in UTC' }),
          downPayment: text('24900.00', { description: 'RWF' }),
          loanTitle: text('ISL5-9Months'),
          loanAmount: text('303750.00', { description: 'RWF' }),
          deviceName: text('Rimo Plus'),
          imei: text('860000000000001'),
          repName: text('Test Agent', { description: 'Agent who made the sale' }),
          commission: {
            type: 'object',
            nullable: true,
            description: "The agent's commission. Null until the next sales sync",
            properties: {
              agentRate: text(null, { description: 'Old percentage. Null for fixed amounts' }),
              agentAmount: text('10000.00', { description: 'RWF' }),
              status: { type: 'string', enum: ['unpaid', 'pending', 'paid', 'rejected'] },
              note: text('Payment ref 123', { description: 'Payment reference or reason' }),
              paidAt: text(null, { format: 'date-time' }),
            },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Check that the service is running',
        responses: {
          200: json('Running', {
            type: 'object',
            properties: {
              status: { type: 'string', example: 'ok' },
              service: { type: 'string', example: 'macyemacye-service' },
              timestamp: { type: 'string', format: 'date-time' },
            },
          }),
        },
      },
    },
    '/api/macyemacye/sign-in': {
      get: {
        tags: ['Macye Macye'],
        summary: 'Get sign-in details for the logged-in agent',
        description: 'Returns what Moola needs to open the Intelligra form. Each call is recorded. The form is live: applications submitted there are real.',
        operationId: 'macyeSignIn',
        security: [{ BearerAuth: [] }],
        responses: {
          200: json('Sign-in details', {
            type: 'object',
            properties: { success: { type: 'boolean', example: true }, data: { $ref: '#/components/schemas/MacyeSignIn' } },
          }),
          ...authErrors,
          500: serverError,
        },
      },
    },
    '/api/macyemacye/steps': {
      post: {
        tags: ['Macye Macye'],
        summary: 'Record a step that happened in the app',
        description: 'Saves a browser step of a sign-in to the step log. id_submitted must carry the ID the agent submitted; other steps carry no detail.',
        operationId: 'macyeStep',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['flowId', 'step'],
                properties: {
                  flowId: { type: 'string', format: 'uuid' },
                  step: { type: 'string', enum: ['form_shown', 'id_submitted', 'frame_loaded'] },
                  detail: { type: 'object', properties: { submittedAgentId: { type: 'integer', example: 58 } } },
                },
              },
            },
          },
        },
        responses: {
          201: json('Saved', { type: 'object', properties: { success: { type: 'boolean', example: true } } }),
          400: json('Invalid step', { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string' } } }),
          ...authErrors,
          500: serverError,
        },
      },
    },
    '/api/macyemacye/sales': {
      get: {
        tags: ['Macye Macye'],
        summary: "List the logged-in agent's sales, newest first",
        description: 'Reads saved sales, which are refreshed from Intelligra every 5 minutes by default. National IDs are never returned.',
        operationId: 'macyeSales',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'size', in: 'query', description: 'Larger values are lowered to 100', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          200: json('Sales', {
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  page: { type: 'integer', example: 1 },
                  size: { type: 'integer', example: 20 },
                  total: { type: 'integer', example: 1 },
                  sales: { type: 'array', items: { $ref: '#/components/schemas/MacyeSale' } },
                },
              },
            },
          }),
          ...authErrors,
          500: serverError,
        },
      },
    },
    '/api/macyemacye/sales/summary': {
      get: {
        tags: ['Macye Macye'],
        summary: "Dashboard figures for the logged-in agent's sales",
        description: 'Store, devices sold, customers and amounts, from the saved sales. Inventory and pre-customers are not available from Intelligra.',
        operationId: 'macyeSalesSummary',
        security: [{ BearerAuth: [] }],
        responses: {
          200: json('Summary', {
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  store: { type: 'object', nullable: true, properties: { name: { type: 'string' }, address: { type: 'string' } } },
                  devicesSold: { type: 'integer', example: 1 },
                  customers: { type: 'integer', example: 1 },
                  downPayments: { type: 'string', example: '50000.00' },
                  loanAmount: { type: 'string', example: '250000.00' },
                  lastSaleAt: { type: 'string', format: 'date-time', nullable: true },
                  commissions: {
                    type: 'object',
                    description: 'Commission by status: unpaid, pending, paid and rejected',
                    additionalProperties: { type: 'object', properties: { count: { type: 'integer', example: 1 }, amount: { type: 'string', example: '10000.00' } } },
                  },
                },
              },
            },
          }),
          ...authErrors,
          500: serverError,
        },
      },
    },
    ...adminPaths,
    ...thirdPartyPaths,
  },
};

export default openapi;
