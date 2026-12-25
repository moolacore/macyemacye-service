// API docs of the admin dashboard (/api/macyemacye-admin).
import { bool, day, int, json, list, message, money, obj, ok, oneOf, orNull, ref, serverError, str, time } from './helpers.js';

const ROLES = ['admin', 'finance', 'viewer'];
const SELLER_ROLES = ['agent', 'champion', 'tc'];
const PAYMENT = ['unpaid', 'pending', 'paid', 'rejected'];
const SENDING = ['pending', 'sent', 'failed'];
const base = '/api/macyemacye-admin';

const team = {
  role: oneOf(SELLER_ROLES),
  championId: orNull(int(20, 'DDIN ID. Agents only')),
  tcId: orNull(int(30, 'DDIN ID. Agents and champions only')),
};
const ruleValues = {
  isActive: bool(true, 'false: no commission for this device'),
  tierLimit: int(5000, 'Units per month at the lower amount'),
  tierMode: oneOf(['all', 'extra'], 'Above the limit, the higher amount is for all units of the month, or only the extra ones'),
  volumeGroup: str('RIMO Plus', 'Devices with the same group are counted together'),
  ddinUpTo: money(23010, 'RWF. DDIN receives per device, up to the limit'),
  ddinAbove: money(26550, 'RWF. DDIN receives per device, above the limit'),
  sellerAmount: money(10000, 'RWF. To whoever sells: agent, champion or TC'),
  championAmount: money(3000, "RWF. To the agent's champion"),
  tcAmount: money(2000, "RWF. To the agent's TC"),
  tcOnChampionSale: money(0, 'RWF. To the TC when their champion sells directly'),
};
const rule = { device: str('RIMO Plus', 'As in the sales'), fromDate: day('2026-12-01', 'Kigali sale date, included'), ...ruleValues };
const user = {
  id: int(2), username: str('amina.finance'), name: orNull(str('Amina')), email: orNull(str('amina@example.com')), role: oneOf(ROLES),
  isActive: bool(true, 'false: access removed'), mustChangePassword: bool(false, 'true: still on a temporary password'),
  lockedUntil: orNull(time('UTC. Set after 5 wrong passwords in a row')), lastLoginAt: orNull(time('UTC. Left out for a user just added')),
  createdBy: orNull(int(1, 'Dashboard user ID')), createdAt: time(),
};
const totals = {
  sales: int(12), customers: int(11), agents: int(4), stores: int(3), downPayments: money(300000), loanAmount: money(3645000),
  totalValue: money(3945000, 'RWF. Down payments + loans'), avgLoan: money(303750),
};
const customer = { msisdn: orNull(str('250780000001', 'Customer phone number')), firstName: orNull(str('TEST')), lastName: orNull(str('CUSTOMER')) };
const share = obj({ count: int(1), agentAmount: money(10000), ddinAmount: money(13010) });

export const adminSchemas = {
  DashboardUser: obj(user),
  Me: obj({ ...user, canExport: bool(true, 'false for viewers') }),
  TemporaryPassword: obj({ user: ref('DashboardUser'), temporaryPassword: str('<shown once>', 'Shown only in this response') }),
  Session: obj({ token: str('<token>', 'Use with DashboardAuth. Lasts 8 hours'), user: ref('Me') }),
  Analytics: obj({
    range: obj({ from: day('2026-12-01'), to: day('2026-12-30') }),
    summary: obj(totals),
    previous: obj({ from: day('2026-11-01'), to: day('2026-11-30'), ...totals }, { description: 'The period of the same length just before' }),
    trend: list(obj({ day: day('2026-12-01'), sales: int(1), downPayments: money(24900), loanAmount: money(303750) })),
    topAgents: list(obj({ agentId: orNull(int(4)), name: orNull(str('Test Agent')), username: orNull(str('test.agent')), sales: int(3), value: money(985950) })),
    topStores: list(obj({ storeName: orNull(str('Test Store')), sales: int(3), agents: int(1), value: money(985950) })),
    devices: list(obj({ deviceName: orNull(str('Rimo Plus')), sales: int(3) })),
    plans: list(obj({ loanTitle: orNull(str('ISL5-9Months')), sales: int(3), loanAmount: money(911250) })),
    recentSales: list(obj({
      id: int(1), onboardDate: orNull(time()), agentId: orNull(int(4)), agentName: orNull(str('Test Agent')), firstName: customer.firstName,
      lastName: customer.lastName, deviceName: orNull(str('Rimo Plus')), storeName: orNull(str('Test Store')), value: money(328650),
    })),
    sync: obj({
      isMock: bool(false, 'true: test sales'), lastSuccessAt: orNull(time()), lastRunAt: orNull(time()),
      lastRunStatus: orNull(oneOf(['success', 'failed'])), lastError: orNull(str('Intelligra returned 500', 'Set only when the last run failed')),
    }, { description: 'The sales sync with Intelligra' }),
  }),
  AdminSale: obj({
    id: int(1), onboardDate: orNull(time('Sale time, in UTC')), agentId: orNull(int(4)), agentName: orNull(str('Test Agent')), agentUsername: orNull(str('test.agent')),
    ...customer, deviceName: orNull(str('Rimo Plus')), imei: orNull(str('860000000000001')), loanTitle: orNull(str('ISL5-9Months')),
    downPayment: orNull(money(24900)), loanAmount: orNull(money(303750)), storeName: orNull(str('Test Store')), storeAddress: orNull(str('Kigali')), repName: orNull(str('Test Agent')),
  }),
  AdminAgent: obj({
    agentId: int(4), name: orNull(str('Test Agent')), username: orNull(str('test.agent')), agentCategory: orNull(str('AGENT', 'From the DDIN login')),
    role: orNull(oneOf(SELLER_ROLES, 'Null: no team entry yet')), championId: team.championId, tcId: team.tcId,
    teamFrom: orNull(day('2026-12-01', 'Start date of this team entry')), lastSignInAt: orNull(time()), signIns: int(5), sales: int(3), customers: int(3),
    value: money(985950, 'RWF. Down payments + loans'), lastSaleAt: orNull(time()),
  }),
  Commission: obj({
    id: int(1), saleId: int(1), role: oneOf(['seller', 'champion', 'tc'], 'Why this person is paid'),
    sellerId: orNull(int(4, 'Who made the sale')), sellerRole: orNull(oneOf(SELLER_ROLES, 'Null: the seller has no team entry, so no champion or TC is paid')),
    agentId: orNull(int(4, 'Who is paid')), agentName: orNull(str('Test Agent')), agentUsername: orNull(str('test.agent')), repName: orNull(str('Test Agent')),
    onboardDate: orNull(time('Sale time, in UTC')), ...customer, deviceName: orNull(str('Rimo Plus')), saleTotal: money(328650, 'RWF. Down payment + loan'),
    agentRate: orNull(money(null, 'Old percentage. Null for fixed amounts')), ddinRate: orNull(money(null, 'Old percentage. Null for fixed amounts')),
    agentAmount: money(10000, 'RWF. What this person is paid'), ddinAmount: money(13010, 'RWF. What DDIN keeps from the sale, with any rejected commission. On the seller row only, 0 on others'),
    status: oneOf(PAYMENT), note: orNull(str('Payment ref 123', 'Payment reference or reason')), statusAt: orNull(time()), paidAt: orNull(time()), statusByName: orNull(str('Amina')),
  }),
  CommissionPerson: obj({
    agentId: orNull(int(4, 'DDIN ID. Null: sales without an agent')), name: orNull(str('Test Agent')), username: orNull(str('test.agent')),
    repName: orNull(str('Test Agent', 'Name in the sale, for people who never signed in')), roles: list(oneOf(['seller', 'champion', 'tc'])), lastPaidAt: orNull(time()),
    ...Object.fromEntries(PAYMENT.map((s) => [s, obj({ count: int(1), amount: money(10000) })])),
  }),
  CommissionRule: obj(rule),
  SavedCommissionRule: obj({ id: int(1), ...rule, updatedBy: orNull(int(1, 'Dashboard user ID. Null: starting rule')), updatedByName: orNull(str('Amina')), createdAt: time(), updatedAt: time() }),
  Notification: obj({
    id: int(1), saleId: int(1), target: str('fake', 'Which third-party API'), status: oneOf(SENDING), attempts: int(1, 'At most 5, or more while the phone is not registered'),
    responseCode: orNull(int(201, 'HTTP status of the last attempt. Null: no answer')), lastError: orNull(str('The API answered 500', 'Starts with "Phone not registered" while we wait for the phone to be registered')),
    lastAttemptAt: orNull(time()), sentAt: orNull(time()), onboardDate: orNull(time('Sale time, in UTC')), agentId: orNull(int(4)), agentName: orNull(str('Test Agent')),
    ...customer, deviceName: orNull(str('Rimo Plus')), imei: orNull(str('860000000000001')),
  }),
};

const unauthorized = json('Not signed in, token expired, password changed, or access removed', obj({
  success: bool(false), code: str('SIGN_IN_REQUIRED'), message: str('Please sign in to the Macye Macye dashboard.'),
}));
const forbidden = json('Your role cannot do this, or a temporary password is not changed yet (code PASSWORD_CHANGE_REQUIRED)', obj({
  success: bool(false), code: str('PASSWORD_CHANGE_REQUIRED', 'Only for a temporary password'), message: str('Change your temporary password first.'),
}));

const query = (name, schema, description) => ({ name, in: 'query', ...(description && { description }), schema });
const idParam = (description) => ({ name: 'id', in: 'path', required: true, description, schema: { type: 'integer', minimum: 1 } });
const paging = (max) => [
  query('page', { type: 'integer', minimum: 1, default: 1 }),
  query('size', { type: 'integer', minimum: 1, default: 20 }, max),
];
const exportSize = 'Up to 5000 for admin and finance (CSV export), 100 for viewer';
const dates = (missing) => [
  query('from', { type: 'string', format: 'date' }, `Kigali date, included. ${missing}`),
  query('to', { type: 'string', format: 'date' }, 'Kigali date, included'),
];
const last30 = 'Default: the 30 days that end on `to` (today if left out)';
const allDates = 'Leave out both dates for all dates';
const body = (properties, required, extra = {}) => ({
  required: true, content: { 'application/json': { schema: obj(properties, { ...(required && { required }), ...extra }) } },
});
const paged = (name, item, more = {}) => ok(obj({ page: int(1), size: int(20), total: int(1), ...more, [name]: list(ref(item)) }));

// who: which roles may call it. Null: no sign-in needed.
const route = (tag, summary, who, { responses, ...rest }) => ({
  tags: [tag],
  summary,
  ...(who && { security: [{ DashboardAuth: [] }] }),
  ...rest,
  description: [who && `**Roles:** ${who}.`, rest.description].filter(Boolean).join('\n\n') || undefined,
  responses: { ...responses, ...(who && { 401: unauthorized }), ...(who && who !== ANYONE && { 403: forbidden }), 500: serverError },
});
const ANYONE = 'any, also with a temporary password';
const ALL = 'admin, finance, viewer';
const ADMIN = 'admin';
const ACCOUNT = 'Admin: account';
const REPORTS = 'Admin: sales and agents';
const COMMISSIONS = 'Admin: commissions';
const USERS = 'Admin: users';

export const adminTags = [
  { name: ACCOUNT, description: 'Sign in here first. Dashboard accounts are separate from DDIN logins' },
  { name: REPORTS, description: 'Figures, sales, agents and notifications to third parties' },
  { name: COMMISSIONS, description: 'Who is paid what, the payment status, and the rules behind the amounts' },
  { name: USERS, description: 'Who may use the dashboard' },
];

export const adminPaths = {
  [`${base}/auth/login`]: {
    post: route(ACCOUNT, 'Sign in', null, {
      description: '5 wrong passwords in a row lock the account for 15 minutes. If `user.mustChangePassword` is true, change the password before anything else.',
      requestBody: body({ username: str('amina.finance'), password: { type: 'string', format: 'password' } }, ['username', 'password']),
      responses: {
        200: ok(ref('Session'), 'Signed in'),
        401: json('Wrong username or password', message('Wrong username or password.')),
        423: json('Locked', message('Too many wrong passwords. Try again after 15 minutes, or ask an admin to reset your password.')),
      },
    }),
  },
  [`${base}/auth/change-password`]: {
    post: route(ACCOUNT, 'Change your own password', ANYONE, {
      description: 'Returns a new token. Older tokens stop working.',
      requestBody: body({
        currentPassword: { type: 'string', format: 'password' },
        newPassword: { type: 'string', format: 'password', minLength: 10, maxLength: 200, description: 'Letters and numbers, without the username' },
      }, ['currentPassword', 'newPassword']),
      responses: { 200: ok(ref('Session'), 'Changed'), 400: json('Wrong current password, or new password refused', message('Use at least 10 characters.')) },
    }),
  },
  [`${base}/me`]: { get: route(ACCOUNT, 'Your own account', ANYONE, { responses: { 200: ok(ref('Me')) } }) },

  [`${base}/analytics`]: {
    get: route(REPORTS, 'Totals, daily trend, top lists and sync status', ALL, {
      parameters: dates(last30),
      responses: { 200: ok(ref('Analytics')), 400: json('Invalid dates', message('Invalid date range.')) },
    }),
  },
  [`${base}/sales`]: {
    get: route(REPORTS, 'All sales, newest first', ALL, {
      description: 'National IDs are never returned.',
      parameters: [
        ...dates(last30), query('agentId', { type: 'integer' }), query('store', { type: 'string' }, 'Exact store name'),
        query('search', { type: 'string' }, 'Customer, phone, IMEI, device, rep or agent name'), ...paging(exportSize),
      ],
      responses: {
        200: paged('sales', 'AdminSale', { range: obj({ from: day('2026-12-01'), to: day('2026-12-30') }) }),
        400: json('Invalid dates', message('Invalid date range.')),
      },
    }),
  },
  [`${base}/stores`]: { get: route(REPORTS, 'Store names, for the sales filter', ALL, { responses: { 200: ok(list(str('Test Store'))) } }) },
  [`${base}/agents`]: {
    get: route(REPORTS, 'Agents, champions and TCs, with all-time figures', ALL, {
      description: 'Everyone who opened Macye Macye, has a sale or has a team entry.',
      parameters: [query('role', oneOf([...SELLER_ROLES, 'none']), 'none: has sales but no role yet'), query('search', { type: 'string' }, 'Exact DDIN ID, or part of a name or username'), ...paging(exportSize)],
      responses: { 200: paged('agents', 'AdminAgent'), 400: json('Invalid filter', message('Unknown role.')) },
    }),
  },
  [`${base}/notifications`]: {
    get: route(REPORTS, 'Whether each sale was sent to the third-party API', ALL, {
      description: 'For the API now set in NOTIFICATION_TARGET. New and failed ones are sent after each sales sync, up to 5 attempts. If the phone is not registered there yet: every hour, for 7 days.',
      parameters: [...dates(allDates), query('status', oneOf(SENDING)), ...paging('Up to 100')],
      responses: {
        200: paged('notifications', 'Notification', { summary: obj({ pending: int(0), sent: int(1), failed: int(0) }, { description: 'Per status, whatever the status filter' }) }),
        400: json('Invalid filter', message('Unknown status.')),
      },
    }),
  },

  [`${base}/commissions`]: {
    get: route(COMMISSIONS, 'Commissions, one per sale and person paid', ALL, {
      parameters: [
        ...dates(allDates), query('status', oneOf(PAYMENT)), query('role', oneOf(['seller', 'champion', 'tc']), 'Why they are paid'), query('agentId', { type: 'integer' }, 'Who is paid'),
        query('search', { type: 'string' }, 'Customer, phone, IMEI, rep, agent or note'), ...paging(exportSize),
      ],
      responses: {
        200: paged('commissions', 'Commission', {
          summary: obj(Object.fromEntries(PAYMENT.map((s) => [s, share])), { description: 'Per status, whatever the status filter' }),
        }),
        400: json('Invalid filter', message('Unknown status.')),
      },
    }),
  },
  [`${base}/commissions/people`]: {
    get: route(COMMISSIONS, 'What each person is owed and has been paid', ALL, {
      parameters: [...dates(allDates), query('search', { type: 'string' }, 'Exact DDIN ID, or part of a name or username'), ...paging(exportSize)],
      responses: { 200: paged('people', 'CommissionPerson'), 400: json('Invalid dates', message('Invalid date range.')) },
    }),
  },
  [`${base}/commissions/status`]: {
    post: route(COMMISSIONS, 'Set the payment status of commissions', 'admin, finance', {
      description: 'Changes all of them or none. **Records the status only; it does not send money.** Rejecting needs a note, and DDIN then keeps the amount. Only an admin can change a paid one back to unpaid, with a note.',
      requestBody: body({
        ids: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'integer' }, example: [1] }, status: oneOf(PAYMENT),
        note: { type: 'string', maxLength: 255, example: 'Payment ref 123', description: 'Payment reference or reason. The agent sees it' },
      }, ['ids', 'status']),
      responses: {
        200: ok(obj({ updated: int(1) }), 'Changed'),
        400: json('Invalid request', message('Choose 1 to 500 commissions.')),
        404: json('Not found', message('Commission not found. Refresh the page and try again.')),
        409: json('Not allowed from the current status', message('Commission #1 is paid and cannot be changed to pending. Nothing was changed.')),
      },
    }),
  },
  [`${base}/commissions/rules`]: {
    get: route(COMMISSIONS, 'Commission rules per device, newest first', ALL, {
      responses: { 200: ok(obj({ rules: list(ref('SavedCommissionRule')), devicesWithoutRule: { ...list(str('LENIX Pro')), description: 'Devices sold that get no commission yet' }, monthVolumes: list(obj({ volumeGroup: str('RIMO Plus'), units: int(120, 'Sold this month, Kigali time') })) })) },
    }),
    post: route(COMMISSIONS, 'Add or change the commission rule of a device', ADMIN, {
      description: [
        '- **Send only what changes.** Other fields keep the value in force on `fromDate`.',
        '- **Dates:** the rule applies from `fromDate` (default: today) until the next later rule of the device. The same device and date replaces that rule.',
        '- **What is recalculated:** unpaid commissions of those sales. Pending, paid and rejected ones keep their amount.',
        '- **A new device** needs `tierLimit` and all amounts except `tcOnChampionSale`.',
      ].join('\n'),
      requestBody: body(rule, ['device'], { example: { device: 'RIMO Plus', fromDate: '2026-12-01', tcOnChampionSale: 2000 } }),
      responses: {
        201: ok(obj({ rule: ref('CommissionRule'), applied: bool(true, 'false: applied at the next sales sync instead') }), 'Saved'),
        400: json('Invalid rule', message('The commissions add up to 30000, more than DDIN receives per device.')),
      },
    }),
  },
  [`${base}/agents/{id}/team`]: {
    put: route(COMMISSIONS, "Set a seller's role, champion and TC from a date on", ADMIN, {
      description: 'Record TCs first, then champions, then agents. Unpaid commissions of sales from `fromDate` on are recalculated.',
      parameters: [idParam('DDIN ID of the seller')],
      requestBody: body({ ...team, fromDate: day('2026-12-01', 'Kigali date, included. Default: today') }, ['role']),
      responses: {
        200: ok(obj({ userId: int(4), ...team, fromDate: day('2026-12-01'), applied: bool(true, 'false: applied at the next sales sync instead') }), 'Saved'),
        400: json('Invalid team', message('20 is not recorded as a champion. Set that role first.')),
      },
    }),
  },
  [`${base}/commissions/rates`]: {
    get: route(COMMISSIONS, 'Old percentage rates, for the record', ALL, {
      deprecated: true,
      responses: {
        200: ok(obj({
          current: orNull(obj({}, { description: 'Always null: percentages are no longer used' })),
          history: list(obj({ id: int(1), agentRate: money(5, 'Percent'), ddinRate: money(5, 'Percent'), createdAt: time(), createdByName: orNull(str('Amina')) })),
        })),
      },
    }),
    post: route(COMMISSIONS, 'No longer used', ADMIN, {
      deprecated: true,
      description: 'Always refused. Use the commission rules.',
      responses: { 409: json('Not used', message('Commissions are now fixed amounts per device. Change them in the commission rules.')) },
    }),
  },

  [`${base}/users`]: {
    get: route(USERS, 'Dashboard users', ADMIN, { responses: { 200: ok(list(ref('DashboardUser'))) } }),
    post: route(USERS, 'Add a user with a temporary password', ADMIN, {
      requestBody: body({
        username: { type: 'string', pattern: '^[a-z0-9._-]{3,50}$', example: 'amina.finance' }, role: oneOf(ROLES), name: str('Amina'), email: str('amina@example.com'),
      }, ['username', 'role']),
      responses: {
        201: ok(ref('TemporaryPassword'), 'Added'),
        400: json('Invalid username or role', message('Role must be one of: admin, finance, viewer.')),
        409: json('Username taken', message('This username is taken.')),
      },
    }),
  },
  [`${base}/users/{id}`]: {
    patch: route(USERS, "Change a user's role, access, name or email", ADMIN, {
      description: 'You cannot remove your own admin access.',
      parameters: [idParam('Dashboard user ID')],
      requestBody: body({ role: oneOf(ROLES), isActive: bool(true, 'false: remove access'), name: str('Amina'), email: str('amina@example.com') }),
      responses: {
        200: ok(ref('DashboardUser'), 'Changed'),
        400: json('Invalid change', message('You cannot remove your own admin access.')),
        404: json('Not found', message('User not found.')),
      },
    }),
  },
  [`${base}/users/{id}/reset-password`]: {
    post: route(USERS, 'Give a user a new temporary password', ADMIN, {
      description: 'Also signs them out everywhere.',
      parameters: [idParam('Dashboard user ID')],
      responses: { 200: ok(ref('TemporaryPassword'), 'Reset'), 404: json('Not found', message('User not found.')) },
    }),
  },
};
