const message = (example) => ({
  type: 'object',
  properties: {
    success: { type: 'boolean', example: false },
    message: { type: 'string', example },
  },
});
const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const text = (example, extra = {}) => ({ type: 'string', nullable: true, example, ...extra });

const authErrors = {
  401: json('No login token. A direct call also returns 401 for a bad or expired token', message('Authentication required')),
  403: json('The login has no valid DDIN agent ID', message('Your account has no DDIN agent ID.')),
  429: json('Through the API gateway only: bad or expired token', message('Your session has expired. Please log in again to continue.')),
};
const serverError = json('Something failed on the server', message('Something went wrong. Please try again.'));

const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Macye Macye Service API',
    version: '1.0.0',
    description: [
      'Connects Moola to Intelligra device financing.',
      '',
      '- **To try it:** log in with `POST /v1/agency/auth/login` on the gateway, then press **Authorize** and paste the `accessToken`.',
      "- **Agent ID:** always read from the login token, so an agent cannot ask for another agent's data.",
      '- **Through the gateway:** replace `/api` with `/v1`.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Health', description: 'Service check' },
    { name: 'Macye Macye', description: 'Agent sign-in and sales' },
    { name: 'Macye Macye Admin', description: 'Admin dashboard with its own accounts (macyemacye_dashboard_users), not DDIN logins. Sign in with POST /api/macyemacye-admin/auth/login and use the token with DashboardAuth. Roles: admin, finance, viewer' },
  ],
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'accessToken from POST /v1/agency/auth/login' },
      DashboardAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'token from POST /api/macyemacye-admin/auth/login. Lasts 8 hours' },
    },
    schemas: {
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
          repName: text('Vedaste MUTABAZI', { description: 'Agent who made the sale' }),
          commission: {
            type: 'object',
            nullable: true,
            description: "The agent's commission. Null until the next sales sync",
            properties: {
              agentRate: text('5.00', { description: 'Percent of down payment + loan' }),
              agentAmount: text('16432.50', { description: 'RWF' }),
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
                    additionalProperties: { type: 'object', properties: { count: { type: 'integer', example: 1 }, amount: { type: 'string', example: '16432.50' } } },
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
    '/api/macyemacye-admin/auth/login': {
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Sign in with a dashboard account. 5 wrong passwords lock it for 15 minutes',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string' } } } } } },
        responses: {
          200: json('Signed in. If user.mustChangePassword is true, change the password before anything else', { type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'object', properties: { token: { type: 'string' }, user: { type: 'object' } } } } }),
          401: json('Wrong username or password', message('Wrong username or password.')),
          423: json('Locked after too many wrong passwords', message('Too many wrong passwords. Try again after 15 minutes, or ask an admin to reset your password.')),
          500: serverError,
        },
      },
    },
    '/api/macyemacye-admin/auth/change-password': {
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Change your own password. Returns a new token; older tokens stop working',
        security: [{ DashboardAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', description: 'At least 10 characters, letters and numbers, not containing the username' } } } } } },
        responses: {
          200: json('Changed', { type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'object', properties: { token: { type: 'string' }, user: { type: 'object' } } } } }),
          400: json('Wrong current password or weak new password', message('Use at least 10 characters.')),
          401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')),
          500: serverError,
        },
      },
    },
    '/api/macyemacye-admin/users/{id}/reset-password': {
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Give a user a new temporary password, returned once; signs them out (admin only)',
        security: [{ DashboardAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: json('Reset', { type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'object', properties: { temporaryPassword: { type: 'string' }, user: { type: 'object' } } } } }),
          401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')),
          403: json('Not an admin', message('Your role cannot do this.')),
          404: json('Not found', message('User not found.')),
          500: serverError,
        },
      },
    },
    '/api/macyemacye-admin/me': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Your dashboard role',
        security: [{ DashboardAuth: [] }],
        parameters: [],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/analytics': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Totals, daily trend, top agents, stores, devices, plans and sync status',
        security: [{ DashboardAuth: [] }],
        parameters: [{ name: 'from', in: 'query', description: 'Kigali date, included. Default: 29 days before to', schema: { type: 'string', format: 'date' } }, { name: 'to', in: 'query', description: 'Kigali date, included. Default: today', schema: { type: 'string', format: 'date' } }],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 400: json('Invalid date range', message('Invalid date range.')), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/sales': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'All sales, newest first. National IDs are never returned',
        security: [{ DashboardAuth: [] }],
        parameters: [{ name: 'from', in: 'query', description: 'Kigali date, included. Default: 29 days before to', schema: { type: 'string', format: 'date' } }, { name: 'to', in: 'query', description: 'Kigali date, included. Default: today', schema: { type: 'string', format: 'date' } }, { name: 'agentId', in: 'query', schema: { type: 'integer' } }, { name: 'store', in: 'query', schema: { type: 'string' } }, { name: 'search', in: 'query', description: 'Customer, phone, IMEI, device, rep or agent name', schema: { type: 'string' } }, { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'size', in: 'query', description: 'Up to 5000 for admin and finance (CSV export), 100 for viewer', schema: { type: 'integer', default: 20 } }],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/commissions': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Commissions, one per sale, with totals per status',
        security: [{ DashboardAuth: [] }],
        parameters: [
          { name: 'from', in: 'query', description: 'Kigali sale date, included. Leave out both dates for all dates', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', description: 'Kigali sale date, included', schema: { type: 'string', format: 'date' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['unpaid', 'pending', 'paid', 'rejected'] } },
          { name: 'agentId', in: 'query', schema: { type: 'integer' } },
          { name: 'search', in: 'query', description: 'Customer, phone, IMEI, rep, agent or note', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'size', in: 'query', description: 'Up to 5000 for admin and finance, 100 for viewer', schema: { type: 'integer', default: 20 } },
        ],
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 400: json('Invalid filter', message('Unknown status.')), 401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/commissions/status': {
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Set the payment status of commissions (admin and finance). Changes all of them or none',
        description: 'Records the status only; it does not send money. Rejecting needs a note. Only an admin can change a paid commission back to unpaid, with a note.',
        security: [{ DashboardAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['ids', 'status'], properties: { ids: { type: 'array', maxItems: 500, items: { type: 'integer' } }, status: { type: 'string', enum: ['unpaid', 'pending', 'paid', 'rejected'] }, note: { type: 'string', maxLength: 255, description: 'Payment reference or reason. The agent sees it' } } } } } },
        responses: { 200: json('Changed', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object', properties: { updated: { type: 'integer' } } } } }), 400: json('Invalid request', message('Choose 1 to 500 commissions.')), 401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')), 403: json('Role too low', message('Your role cannot do this.')), 404: json('Not found', message('Commission not found. Refresh the page and try again.')), 409: json('Change not allowed from the current status', message('Commission #1 is paid and cannot be changed to pending. Nothing was changed.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/commissions/rates': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Current commission rates and the last 20 changes',
        security: [{ DashboardAuth: [] }],
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')), 500: serverError },
      },
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Set new rates, for sales made from now on (admin only)',
        security: [{ DashboardAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['agentRate', 'ddinRate'], properties: { agentRate: { type: 'number', example: 5 }, ddinRate: { type: 'number', example: 5 } } } } } },
        responses: { 201: json('Saved', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 400: json('Invalid rates', message('The two rates together cannot be more than 100%.')), 401: json('Not signed in', message('Please sign in to the Macye Macye dashboard.')), 403: json('Not an admin', message('Your role cannot do this.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/stores': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Store names, for the sales filter',
        security: [{ DashboardAuth: [] }],
        parameters: [],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/agents': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Every agent who opened Macye Macye or has a sale, with all-time figures',
        security: [{ DashboardAuth: [] }],
        parameters: [{ name: 'search', in: 'query', schema: { type: 'string' } }, { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'size', in: 'query', description: 'Up to 5000 for admin and finance (CSV export), 100 for viewer', schema: { type: 'integer', default: 20 } }],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/users': {
      get: {
        tags: ['Macye Macye Admin'],
        summary: 'Dashboard users (admin only)',
        security: [{ DashboardAuth: [] }],
        parameters: [],
        
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
      post: {
        tags: ['Macye Macye Admin'],
        summary: 'Create a user with a temporary password, returned once as temporaryPassword (admin only)',
        security: [{ DashboardAuth: [] }],
        parameters: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'role'], properties: { username: { type: 'string', example: 'amina.finance' }, email: { type: 'string' }, role: { type: 'string', enum: ['admin', 'finance', 'viewer'] }, name: { type: 'string' }, username: { type: 'string' } } } } } },
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 400: json('Missing user ID or unknown role', message('Unknown role.')), 409: json('Username taken', message('This username is taken.')), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
    '/api/macyemacye-admin/users/{id}': {
      patch: {
        tags: ['Macye Macye Admin'],
        summary: 'Change role or access (admin only). You cannot remove your own admin access',
        security: [{ DashboardAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { role: { type: 'string', enum: ['admin', 'finance', 'viewer'] }, isActive: { type: 'boolean' }, name: { type: 'string' }, username: { type: 'string' } } } } } },
        responses: { 200: json('OK', { type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }), 400: json('Invalid change', message('You cannot remove your own admin access.')), 404: json('Not found', message('User not found.')), 401: json('Not signed in, token expired, password changed, or access removed', message('Please sign in to the Macye Macye dashboard.')), 403: json('Temporary password not yet changed (code PASSWORD_CHANGE_REQUIRED), or role too low', message('Change your temporary password first.')), 500: serverError },
      },
    },
  },
};

export default openapi;
