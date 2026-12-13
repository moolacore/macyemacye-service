import { QueryTypes } from 'sequelize';
import sequelize from '../db/config.js';
import config from '../config/index.js';
import Commission, { COMMISSION_STATUSES } from '../models/Commission.js';
import CommissionRate from '../models/CommissionRate.js';
import StepLog from '../models/StepLog.js';

const { useMock } = config.intelligra;
const num = (v) => Number(v || 0);
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// ── Rules ──
// Returns what is wrong with a pair of rates, or null.
export const rateProblem = (agentRate, ddinRate) => {
  for (const rate of [agentRate, ddinRate]) {
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100) return 'Each rate must be a number from 0 to 100.';
    if (Number(rate.toFixed(2)) !== rate) return 'Use at most 2 decimals.';
  }
  return Number((agentRate + ddinRate).toFixed(2)) > 100 ? 'The two rates together cannot be more than 100%.' : null;
};

const NEXT_STATUSES = {
  unpaid: ['pending', 'paid', 'rejected'],
  pending: ['paid', 'unpaid', 'rejected'],
  rejected: ['unpaid'],
  paid: ['unpaid'],
};

// Returns why a commission cannot get this status, or null.
export const statusProblem = ({ status: from, agentId }, to, { role, note }) => {
  if (!NEXT_STATUSES[from]?.includes(to)) return `is ${from} and cannot be changed to ${to}`;
  if (from === 'paid' && role !== 'admin') return 'is paid. Only an admin can undo a payment';
  if (from === 'paid' && !note) return 'is paid. Give a reason to undo the payment';
  if (to === 'rejected' && !note) return 'needs a reason to be rejected';
  if (!agentId && (to === 'paid' || to === 'pending')) return 'has no agent to pay';
  return null;
};

// ── Calculation ──
const SALE_TOTAL = '(COALESCE(s.downPayment, 0) + COALESCE(s.loanAmount, 0))';

// Gives every sale a commission, using the rates in force when the sale was made
// (the first rates, for sales older than those). Safe to run again.
export const syncCommissions = async () => {
  await sequelize.query(
    `INSERT INTO macyemacye_commissions
       (saleId, agentId, saleTotal, agentRate, ddinRate, agentAmount, ddinAmount, status, createdAt, updatedAt)
     SELECT s.id, s.agentId, ${SALE_TOTAL}, r.agentRate, r.ddinRate,
       ROUND(${SALE_TOTAL} * r.agentRate / 100, 2), ROUND(${SALE_TOTAL} * r.ddinRate / 100, 2),
       'unpaid', UTC_TIMESTAMP(), UTC_TIMESTAMP()
     FROM macyemacye_sales s
     LEFT JOIN macyemacye_commissions c ON c.saleId = s.id
     JOIN macyemacye_commission_rates r ON r.id = COALESCE(
       (SELECT MAX(x.id) FROM macyemacye_commission_rates x WHERE x.createdAt <= s.onboardDate),
       (SELECT MIN(y.id) FROM macyemacye_commission_rates y))
     WHERE c.id IS NULL AND s.isMock = :isMock
     ON DUPLICATE KEY UPDATE saleId = VALUES(saleId)`,
    { replacements: { isMock: useMock } },
  );
  // Intelligra can correct a sale later. Only unpaid commissions follow the correction,
  // and they keep their own rates.
  await sequelize.query(
    `UPDATE macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
     SET c.agentId = s.agentId, c.saleTotal = ${SALE_TOTAL},
       c.agentAmount = ROUND(${SALE_TOTAL} * c.agentRate / 100, 2),
       c.ddinAmount = ROUND(${SALE_TOTAL} * c.ddinRate / 100, 2),
       c.updatedAt = UTC_TIMESTAMP()
     WHERE c.status = 'unpaid' AND s.isMock = :isMock
       AND NOT (c.agentId <=> s.agentId AND c.saleTotal = ${SALE_TOTAL})`,
    { replacements: { isMock: useMock } },
  );
};

// ── Rates ──
export const listRates = async () => {
  const rows = await select(
    `SELECT r.id, r.agentRate, r.ddinRate, r.createdAt, COALESCE(u.name, u.username) createdByName
     FROM macyemacye_commission_rates r LEFT JOIN macyemacye_dashboard_users u ON u.id = r.createdBy
     ORDER BY r.id DESC LIMIT 20`,
  );
  return rows.map((r) => ({ ...r, agentRate: num(r.agentRate), ddinRate: num(r.ddinRate) }));
};

export const addRate = (agentRate, ddinRate, createdBy) => CommissionRate.create({ agentRate, ddinRate, createdBy });

// ── List ──
// range is null for all dates. Totals follow every filter except status,
// so the figures per status stay visible while one status is selected.
export const listCommissions = async (range, { agentId, status, search, page, size }) => {
  const where = ['s.isMock = :isMock'];
  const r = { isMock: useMock, limit: size, offset: (page - 1) * size };
  if (range) { where.push('s.onboardDate >= :start AND s.onboardDate < :end'); r.start = range.start; r.end = range.end; }
  if (agentId) { where.push('c.agentId = :agentId'); r.agentId = agentId; }
  if (search) {
    where.push(`(s.msisdn LIKE :search OR s.firstName LIKE :search OR s.lastName LIKE :search OR s.imei LIKE :search
      OR s.repName LIKE :search OR a.name LIKE :search OR a.username LIKE :search OR c.note LIKE :search)`);
    r.search = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  }
  const from = `FROM macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
    LEFT JOIN macyemacye_agents a ON a.agentId = c.agentId
    LEFT JOIN macyemacye_dashboard_users u ON u.id = c.statusBy WHERE ${where.join(' AND ')}`;
  if (status) r.status = status;
  const [groups, rows] = await Promise.all([
    select(`SELECT c.status, COUNT(*) count, SUM(c.agentAmount) agentAmount, SUM(c.ddinAmount) ddinAmount ${from} GROUP BY c.status`, r),
    select(`SELECT c.id, c.saleId, c.agentId, a.name agentName, a.username agentUsername, s.repName, s.onboardDate,
              s.msisdn, s.firstName, s.lastName, s.deviceName, c.saleTotal, c.agentRate, c.ddinRate, c.agentAmount, c.ddinAmount,
              c.status, c.note, c.statusAt, c.paidAt, COALESCE(u.name, u.username) statusByName
            ${from} ${status ? 'AND c.status = :status' : ''}
            ORDER BY s.onboardDate DESC, c.id DESC LIMIT :limit OFFSET :offset`, r),
  ]);
  const summary = Object.fromEntries(COMMISSION_STATUSES.map((name) => {
    const g = groups.find((x) => x.status === name);
    return [name, { count: num(g?.count), agentAmount: num(g?.agentAmount), ddinAmount: num(g?.ddinAmount) }];
  }));
  const total = status ? summary[status].count : COMMISSION_STATUSES.reduce((n, name) => n + summary[name].count, 0);
  return {
    total,
    summary,
    commissions: rows.map((c) => ({
      ...c, saleTotal: num(c.saleTotal), agentRate: num(c.agentRate), ddinRate: num(c.ddinRate),
      agentAmount: num(c.agentAmount), ddinAmount: num(c.ddinAmount),
    })),
  };
};

// ── Payment status ──
// Changes all the given commissions or none. The rows are locked, so two people
// cannot both mark the same commission as paid. Returns { error, httpStatus } or { updated }.
export const changeStatus = (ids, status, note, user) =>
  sequelize.transaction(async (transaction) => {
    const rows = await Commission.findAll({ where: { id: ids }, order: [['id', 'ASC']], lock: transaction.LOCK.UPDATE, transaction });
    if (rows.length !== ids.length) return { httpStatus: 404, error: 'Commission not found. Refresh the page and try again.' };
    for (const row of rows) {
      const problem = statusProblem(row, status, { role: user.role, note });
      if (problem) return { httpStatus: 409, error: `Commission #${row.id} ${problem}. Nothing was changed.` };
    }
    const now = new Date();
    await Commission.update(
      { status, note: note || null, statusBy: user.id, statusAt: now, paidAt: status === 'paid' ? now : null },
      { where: { id: ids }, transaction },
    );
    // In the same transaction, so a payment is never recorded without its history.
    await StepLog.bulkCreate(rows.map((row) => ({
      source: 'server', step: 'commission_status_changed', status: 'ok',
      detail: { by: user.id, commissionId: row.id, from: row.status, to: status, agentAmount: row.agentAmount, note: note || null, previousNote: row.note, previousPaidAt: row.paidAt },
    })), { transaction });
    return { updated: rows.length };
  });

// ── For the agent ──
export const getAgentCommissionSummary = async (agentId) => {
  const rows = await select(
    `SELECT c.status, COUNT(*) count, SUM(c.agentAmount) amount
     FROM macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
     WHERE c.agentId = :agentId AND s.isMock = :isMock GROUP BY c.status`,
    { agentId, isMock: useMock },
  );
  return Object.fromEntries(COMMISSION_STATUSES.map((name) => {
    const g = rows.find((x) => x.status === name);
    return [name, { count: num(g?.count), amount: String(g?.amount ?? '0.00') }];
  }));
};
