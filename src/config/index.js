import dotenv from 'dotenv';
dotenv.config();

const required = ['JWT_SECRET', 'DASHBOARD_JWT_SECRET', 'INTELLIGRA_ACCESS_KEY', 'INTELLIGRA_SALES_KEY'];
// "58:4,60:9" -> Map { 58 => 4, 60 => 9 }. Lets a Moola login act as another
// Intelligra agent ID, for sign-in and for the sales list.
const parseAgentAliases = (value = '') =>
  new Map(value.split(',').map((pair) => pair.split(':').map((n) => Number.parseInt(n, 10)))
    .filter(([from, to]) => from > 0 && to > 0));

const missing = required.filter((name) => !process.env[name]);
if (missing.length) throw new Error(`Missing in .env: ${missing.join(', ')}`);

export default {
  port: Number(process.env.PORT) || 7016,
  jwtSecret: process.env.JWT_SECRET,
  // Signs sign-ins to the Macye Macye admin dashboard. Different from JWT_SECRET on purpose.
  dashboardJwtSecret: process.env.DASHBOARD_JWT_SECRET,
  intelligra: {
    baseUrl: (process.env.INTELLIGRA_BASE_URL || 'https://ddin-gateway.intelligra.io').replace(/\/+$/, ''),
    accessKey: process.env.INTELLIGRA_ACCESS_KEY,
    salesKey: process.env.INTELLIGRA_SALES_KEY,
    // Empty until Intelligra sends it. While empty, agents use the ID form.
    linkSecret: process.env.INTELLIGRA_LINK_SECRET || '',
    useMock: process.env.INTELLIGRA_USE_MOCK === 'true',
  },
  // The third-party API that is told about each sale. Nothing is sent while the URL is empty.
  // A new target name starts again with every sale, so use a different one for each API.
  notifications: {
    url: process.env.NOTIFICATION_URL || '',
    key: process.env.NOTIFICATION_KEY || '',
    target: process.env.NOTIFICATION_TARGET || 'default',
  },
  agentAliases: parseAgentAliases(process.env.AGENT_ID_ALIASES),
  syncCron: process.env.SALES_SYNC_CRON || '*/5 * * * *',
};
