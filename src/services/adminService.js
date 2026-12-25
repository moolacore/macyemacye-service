import { QueryTypes } from 'sequelize';
import sequelize from '../db/config.js';
import config from '../config/index.js';
import SyncRun from '../models/SyncRun.js';
import { utcSql } from '../utils/request.js';

const { useMock } = config.intelligra;
// Sales times are stored in UTC; days and ranges are counted in Kigali time.
const KIGALI_OFFSET = '+02:00';
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const kigaliDay = (date) => new Date(date.getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

// from/to are Kigali dates (YYYY-MM-DD), both included. Default: the last 30 days.
export const parseRange = ({ from, to } = {}) => {
  const today = kigaliDay(new Date());
  const toDay = DATE_RE.test(to || '') ? to : today;
  const fromDay = DATE_RE.test(from || '') ? from : kigaliDay(new Date(new Date(`${toDay}T00:00:00${KIGALI_OFFSET}`).getTime() - 29 * DAY_MS));
  const start = new Date(`${fromDay}T00:00:00${KIGALI_OFFSET}`);
  const end = new Date(new Date(`${toDay}T00:00:00${KIGALI_OFFSET}`).getTime() + DAY_MS);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) return null;
  return { from: fromDay, to: toDay, start, end };
};

const query = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const num = (v) => Number(v || 0);

const RANGE_WHERE = 's.isMock = :isMock AND s.onboardDate >= :start AND s.onboardDate < :end';

const SUMMARY_SQL = `SELECT COUNT(*) sales, COUNT(DISTINCT s.msisdn) customers, COUNT(DISTINCT s.agentId) agents,
    COUNT(DISTINCT s.storeName) stores, COALESCE(SUM(s.downPayment),0) downPayments,
    COALESCE(SUM(s.loanAmount),0) loanAmount, COALESCE(AVG(s.loanAmount),0) avgLoan
  FROM macyemacye_sales s WHERE ${RANGE_WHERE}`;

const toSummary = (row) => ({
  sales: num(row.sales),
  customers: num(row.customers),
  agents: num(row.agents),
  stores: num(row.stores),
  downPayments: num(row.downPayments),
  loanAmount: num(row.loanAmount),
  totalValue: num(row.downPayments) + num(row.loanAmount),
  avgLoan: Math.round(num(row.avgLoan)),
});

export const getAnalytics = async (range) => {
  const r = { isMock: useMock, start: utcSql(range.start), end: utcSql(range.end), limit: 10 };
  // The period of the same length just before this one, for comparison.
  const length = range.end.getTime() - range.start.getTime();
  const prevStart = new Date(range.start.getTime() - length);
  const prev = { isMock: useMock, start: utcSql(prevStart), end: r.start };
  const [[summary], [previous], trend, topAgents, topStores, devices, plans, recent, lastSuccess, lastRun] = await Promise.all([
    query(SUMMARY_SQL, r),
    query(SUMMARY_SQL, prev),
    query(`SELECT DATE(DATE_ADD(s.onboardDate, INTERVAL 2 HOUR)) day, COUNT(*) sales,
             COALESCE(SUM(s.downPayment),0) downPayments, COALESCE(SUM(s.loanAmount),0) loanAmount
           FROM macyemacye_sales s WHERE ${RANGE_WHERE} GROUP BY day ORDER BY day`, r),
    query(`SELECT s.agentId, a.name, a.username, COUNT(*) sales,
             COALESCE(SUM(s.downPayment),0) + COALESCE(SUM(s.loanAmount),0) value
           FROM macyemacye_sales s LEFT JOIN macyemacye_agents a ON a.agentId = s.agentId
           WHERE ${RANGE_WHERE} GROUP BY s.agentId, a.name, a.username ORDER BY value DESC LIMIT :limit`, r),
    query(`SELECT s.storeName, COUNT(*) sales, COUNT(DISTINCT s.agentId) agents,
             COALESCE(SUM(s.downPayment),0) + COALESCE(SUM(s.loanAmount),0) value
           FROM macyemacye_sales s WHERE ${RANGE_WHERE} GROUP BY s.storeName ORDER BY value DESC LIMIT :limit`, r),
    query(`SELECT s.deviceName, COUNT(*) sales FROM macyemacye_sales s WHERE ${RANGE_WHERE}
           GROUP BY s.deviceName ORDER BY sales DESC LIMIT :limit`, r),
    query(`SELECT s.loanTitle, COUNT(*) sales, COALESCE(SUM(s.loanAmount),0) loanAmount FROM macyemacye_sales s
           WHERE ${RANGE_WHERE} GROUP BY s.loanTitle ORDER BY sales DESC LIMIT :limit`, r),
    query(`SELECT s.id, s.onboardDate, s.agentId, a.name agentName, s.firstName, s.lastName, s.deviceName, s.storeName,
             COALESCE(s.downPayment,0) + COALESCE(s.loanAmount,0) value
           FROM macyemacye_sales s LEFT JOIN macyemacye_agents a ON a.agentId = s.agentId
           WHERE ${RANGE_WHERE} ORDER BY s.onboardDate DESC, s.id DESC LIMIT 8`, r),
    SyncRun.findOne({ where: { isMock: useMock, status: 'success' }, order: [['startedAt', 'DESC']], raw: true }),
    SyncRun.findOne({ where: { isMock: useMock }, order: [['startedAt', 'DESC']], raw: true }),
  ]);

  // Every day in the range, so the chart has no gaps.
  const byDay = new Map(trend.map((t) => [String(t.day instanceof Date ? t.day.toISOString().slice(0, 10) : t.day).slice(0, 10), t]));
  const days = [];
  for (let t = new Date(`${range.from}T00:00:00Z`); t.toISOString().slice(0, 10) <= range.to; t = new Date(t.getTime() + DAY_MS)) {
    const day = t.toISOString().slice(0, 10);
    const row = byDay.get(day);
    days.push({ day, sales: num(row?.sales), downPayments: num(row?.downPayments), loanAmount: num(row?.loanAmount) });
  }

  return {
    range: { from: range.from, to: range.to },
    summary: toSummary(summary),
    previous: {
      from: kigaliDay(prevStart),
      to: kigaliDay(new Date(range.start.getTime() - DAY_MS)),
      ...toSummary(previous),
    },
    trend: days,
    topAgents: topAgents.map((a) => ({ agentId: a.agentId, name: a.name, username: a.username, sales: num(a.sales), value: num(a.value) })),
    topStores: topStores.map((s) => ({ storeName: s.storeName, sales: num(s.sales), agents: num(s.agents), value: num(s.value) })),
    devices: devices.map((d) => ({ deviceName: d.deviceName, sales: num(d.sales) })),
    plans: plans.map((p) => ({ loanTitle: p.loanTitle, sales: num(p.sales), loanAmount: num(p.loanAmount) })),
    recentSales: recent.map((x) => ({ ...x, value: num(x.value) })),
    sync: {
      isMock: useMock,
      lastSuccessAt: lastSuccess?.finishedAt ?? null,
      lastRunAt: lastRun?.finishedAt ?? null,
      lastRunStatus: lastRun?.status ?? null,
      lastError: lastRun?.status === 'failed' ? lastRun.errorMessage : null,
    },
  };
};

// All sales, newest first. The customer's national ID is left out on purpose.
export const listSales = async (range, { agentId, store, search, page, size }) => {
  const where = [RANGE_WHERE];
  const r = { isMock: useMock, start: utcSql(range.start), end: utcSql(range.end), limit: size, offset: (page - 1) * size };
  if (agentId) { where.push('s.agentId = :agentId'); r.agentId = agentId; }
  if (store) { where.push('s.storeName = :store'); r.store = store; }
  if (search) {
    where.push(`(s.msisdn LIKE :search OR s.firstName LIKE :search OR s.lastName LIKE :search
      OR s.imei LIKE :search OR s.deviceName LIKE :search OR s.repName LIKE :search OR a.name LIKE :search)`);
    r.search = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  }
  const from = `FROM macyemacye_sales s LEFT JOIN macyemacye_agents a ON a.agentId = s.agentId WHERE ${where.join(' AND ')}`;
  const [[{ total }], rows] = await Promise.all([
    query(`SELECT COUNT(*) total ${from}`, r),
    query(`SELECT s.id, s.onboardDate, s.agentId, a.name agentName, a.username agentUsername, s.msisdn, s.firstName,
             s.lastName, s.deviceName, s.imei, s.loanTitle, s.downPayment, s.loanAmount, s.storeName, s.storeAddress, s.repName
           ${from} ORDER BY s.onboardDate DESC, s.id DESC LIMIT :limit OFFSET :offset`, r),
  ]);
  return {
    total: num(total),
    sales: rows.map((s) => ({ ...s, downPayment: s.downPayment === null ? null : num(s.downPayment), loanAmount: s.loanAmount === null ? null : num(s.loanAmount) })),
  };
};

export const listStores = async () =>
  (await query('SELECT DISTINCT storeName FROM macyemacye_sales WHERE isMock = :isMock AND storeName IS NOT NULL ORDER BY storeName', { isMock: useMock }))
    .map((s) => s.storeName);

// Everyone who has opened Macye Macye, has a sale or has a team entry, with all-time figures.
// role: agent, champion or tc today. none: has sales but no role yet, so no champion or TC is paid.
export const listAgents = async ({ search, role, page, size }) => {
  const r = { isMock: useMock, limit: size, offset: (page - 1) * size };
  const where = [];
  if (role === 'none') where.push('t.id IS NULL AND s.sales > 0');
  else if (role) { where.push('t.role = :role'); r.role = role; }
  if (search) {
    where.push('(CAST(ids.agentId AS CHAR) = :exact OR a.name LIKE :search OR a.username LIKE :search)');
    r.exact = search;
    r.search = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  }
  const from = `FROM (SELECT agentId FROM macyemacye_agents
                     UNION SELECT agentId FROM macyemacye_sales WHERE isMock = :isMock AND agentId IS NOT NULL
                     UNION SELECT userId FROM macyemacye_seller_teams) ids
    LEFT JOIN macyemacye_seller_teams t ON t.id = (SELECT x.id FROM macyemacye_seller_teams x
      WHERE x.userId = ids.agentId AND x.fromDate <= DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)) ORDER BY x.fromDate DESC LIMIT 1)
    LEFT JOIN macyemacye_agents a ON a.agentId = ids.agentId
    LEFT JOIN (SELECT agentId, COUNT(*) sales, COALESCE(SUM(downPayment),0) + COALESCE(SUM(loanAmount),0) value,
                      COUNT(DISTINCT msisdn) customers, MAX(onboardDate) lastSaleAt
               FROM macyemacye_sales WHERE isMock = :isMock GROUP BY agentId) s ON s.agentId = ids.agentId
    LEFT JOIN (SELECT agentId, COUNT(*) signIns FROM macyemacye_sign_ins GROUP BY agentId) si ON si.agentId = ids.agentId
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
  const [[{ total }], rows] = await Promise.all([
    query(`SELECT COUNT(*) total ${from}`, r),
    query(`SELECT ids.agentId, a.name, a.username, a.agentCategory, t.role, t.championId, t.tcId, t.fromDate teamFrom, a.lastSignInAt, COALESCE(si.signIns,0) signIns,
             COALESCE(s.sales,0) sales, COALESCE(s.customers,0) customers, COALESCE(s.value,0) value, s.lastSaleAt
           ${from} ORDER BY value DESC, ids.agentId LIMIT :limit OFFSET :offset`, r),
  ]);
  return {
    total: num(total),
    agents: rows.map((a) => ({ ...a, signIns: num(a.signIns), sales: num(a.sales), customers: num(a.customers), value: num(a.value) })),
  };
};
