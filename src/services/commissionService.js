import { Op, QueryTypes } from 'sequelize';
import sequelize from '../db/config.js';
import config from '../config/index.js';
import Commission, { COMMISSION_STATUSES } from '../models/Commission.js';
import CommissionRule from '../models/CommissionRule.js';
import DashboardUser from '../models/DashboardUser.js';
import SellerTeam from '../models/SellerTeam.js';
import StepLog from '../models/StepLog.js';
import logger from '../utils/logger.js';
import { utcSql } from '../utils/request.js';
import { AMOUNT_FIELDS, ddinReceives } from './commissionRules.js';

const { useMock } = config.intelligra;
const num = (v) => Number(v || 0);
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// ── Rules ──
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
const SALE_TIME = 'COALESCE(s.onboardDate, s.createdAt)';
const KIGALI_TIME = `DATE_ADD(${SALE_TIME}, INTERVAL 2 HOUR)`;
// The rule for the device, and the seller's team entry, in force on the day of the sale.
const RULE_JOIN = `JOIN macyemacye_commission_rules r ON r.isActive = 1 AND r.id = (
  SELECT x.id FROM macyemacye_commission_rules x
  WHERE x.device = TRIM(s.deviceName) AND x.fromDate <= DATE(${KIGALI_TIME}) ORDER BY x.fromDate DESC LIMIT 1)`;
const TEAM_JOIN = `LEFT JOIN macyemacye_seller_teams t ON t.id = (
  SELECT x.id FROM macyemacye_seller_teams x
  WHERE x.userId = s.agentId AND x.fromDate <= DATE(${KIGALI_TIME}) ORDER BY x.fromDate DESC LIMIT 1)`;

// Who should get what: one row per sale and person paid. The seller always has a row,
// because it also carries DDIN's share.
const TC_AMOUNT = "IF(t.role = 'champion', r.tcOnChampionSale, r.tcAmount)";
const HAS_CHAMPION = "(t.role = 'agent' AND t.championId IS NOT NULL AND r.championAmount > 0)";
const HAS_TC = `(t.role IN ('agent', 'champion') AND t.tcId IS NOT NULL AND ${TC_AMOUNT} > 0)`;
const SHARES = `(
  SELECT s.id saleId, 'seller' role, s.agentId, ${SALE_TOTAL} saleTotal, r.sellerAmount amount
  FROM macyemacye_sales s ${RULE_JOIN} WHERE s.isMock = :isMock
  UNION ALL
  SELECT s.id, 'champion', t.championId, ${SALE_TOTAL}, r.championAmount
  FROM macyemacye_sales s ${RULE_JOIN} ${TEAM_JOIN}
  WHERE s.isMock = :isMock AND ${HAS_CHAMPION}
  UNION ALL
  SELECT s.id, 'tc', t.tcId, ${SALE_TOTAL}, ${TC_AMOUNT}
  FROM macyemacye_sales s ${RULE_JOIN} ${TEAM_JOIN}
  WHERE s.isMock = :isMock AND ${HAS_TC}
)`;

// Every sale with a rule, oldest first, with its seller row's DDIN share and what is paid out for it.
// The month's units are counted in ddinReceives, not with OVER (...), which needs MySQL 8.
const DDIN_ROWS = `SELECT s.id saleId, DATE_FORMAT(${KIGALI_TIME}, '%Y-%m') month, LOWER(r.volumeGroup) volumeGroup,
    r.tierMode, r.tierLimit, r.ddinUpTo, r.ddinAbove, c.id commissionId, c.ddinAmount, p.amount paidOut
  FROM macyemacye_sales s ${RULE_JOIN}
  LEFT JOIN macyemacye_commissions c ON c.saleId = s.id AND c.role = 'seller' AND c.agentRate IS NULL
  LEFT JOIN (SELECT saleId, SUM(IF(status = 'rejected', 0, agentAmount)) amount FROM macyemacye_commissions GROUP BY saleId) p ON p.saleId = s.id
  WHERE s.isMock = :isMock ORDER BY ${SALE_TIME}, s.id`;
const UPDATE_BATCH = 1000;

const updateDdinShares = async (transaction) => {
  const rows = await sequelize.query(DDIN_ROWS, { replacements: { isMock: useMock }, type: QueryTypes.SELECT, transaction });
  const received = ddinReceives(rows);
  // Few different amounts, so one update per amount.
  const changes = new Map();
  for (const row of rows) {
    if (!row.commissionId) continue;
    const share = (received.get(row.saleId) - num(row.paidOut)).toFixed(2);
    if (Number(share) === num(row.ddinAmount)) continue;
    if (!changes.has(share)) changes.set(share, []);
    changes.get(share).push(row.commissionId);
  }
  for (const [share, ids] of changes) {
    for (let i = 0; i < ids.length; i += UPDATE_BATCH) {
      await sequelize.query('UPDATE macyemacye_commissions SET ddinAmount = :share WHERE id IN (:ids)', {
        replacements: { share, ids: ids.slice(i, i + UPDATE_BATCH) }, transaction,
      });
    }
  }
};

// Gives every sale its commissions, following the admin's rules. Safe to run again.
// Only unpaid commissions follow a corrected sale, team or rule. Commissions already pending,
// paid or rejected under the old percentages (agentRate is set) are left as they were.
export const syncCommissions = () => sequelize.transaction(async (transaction) => {
  const run = (sql) => sequelize.query(sql, { replacements: { isMock: useMock }, transaction });
  // No rule for the device, or a champion or TC who no longer gets a share.
  // Checked per sale: joining SHARES here takes minutes with many sales.
  await run(
    `DELETE c FROM macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
     LEFT ${RULE_JOIN} ${TEAM_JOIN}
     WHERE c.status = 'unpaid' AND s.isMock = :isMock
       AND (r.id IS NULL OR (c.role = 'champion' AND ${HAS_CHAMPION} IS NOT TRUE) OR (c.role = 'tc' AND ${HAS_TC} IS NOT TRUE))`,
  );
  await run(
    `UPDATE macyemacye_commissions c JOIN ${SHARES} w ON w.saleId = c.saleId AND w.role = c.role
     SET c.agentId = w.agentId, c.saleTotal = w.saleTotal, c.agentRate = NULL, c.ddinRate = NULL,
       c.agentAmount = w.amount, c.updatedAt = UTC_TIMESTAMP()
     WHERE c.status = 'unpaid'
       AND NOT (c.agentId <=> w.agentId AND c.saleTotal = w.saleTotal AND c.agentRate IS NULL AND c.agentAmount = w.amount)`,
  );
  await run(
    `INSERT INTO macyemacye_commissions
       (saleId, role, agentId, saleTotal, agentAmount, ddinAmount, status, createdAt, updatedAt)
     SELECT w.saleId, w.role, w.agentId, w.saleTotal, w.amount, 0, 'unpaid', UTC_TIMESTAMP(), UTC_TIMESTAMP()
     FROM ${SHARES} w
     LEFT JOIN macyemacye_commissions c ON c.saleId = w.saleId AND c.role = w.role
     LEFT JOIN macyemacye_commissions old ON old.saleId = w.saleId AND old.agentRate IS NOT NULL
     WHERE c.id IS NULL AND old.id IS NULL`,
  );
  // DDIN's share is kept on the seller's row. It follows the month's volume even after the
  // seller is paid, because the volume is only final when the month ends.
  // DDIN keeps the amount of a rejected commission.
  await updateDdinShares(transaction);
});

// Applies a saved change now. If that fails, the next sales sync applies it.
export const applyChanges = async () => {
  try {
    await syncCommissions();
    return true;
  } catch (error) {
    logger.error('Could not apply commission changes', { error: error.parent?.code || error.message });
    return false;
  }
};

// ── Rules ──
const plainRule = (rule) => ({ ...rule, isActive: Boolean(rule.isActive), ...Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, num(rule[f])])) });

// Every rule, newest first, the devices sold that have none, and the units sold this month (Kigali time)
// per volume group, which decide what DDIN receives.
export const listRules = async () => {
  const [rules, missing, volumes, users] = await Promise.all([
    CommissionRule.findAll({ order: [['device', 'ASC'], ['fromDate', 'DESC']], raw: true }),
    select(`SELECT DISTINCT TRIM(s.deviceName) device FROM macyemacye_sales s
            LEFT JOIN macyemacye_commission_rules r ON r.device = TRIM(s.deviceName)
            WHERE s.isMock = :isMock AND s.deviceName IS NOT NULL AND r.id IS NULL`, { isMock: useMock }),
    select(`SELECT r.volumeGroup, COUNT(*) units FROM macyemacye_sales s ${RULE_JOIN}
            WHERE s.isMock = :isMock AND DATE_FORMAT(${KIGALI_TIME}, '%Y-%m') = DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR), '%Y-%m')
            GROUP BY r.volumeGroup`, { isMock: useMock }),
    DashboardUser.findAll({ attributes: ['id', 'name', 'username'], raw: true }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name || u.username]));
  return {
    rules: rules.map((rule) => ({ ...plainRule(rule), updatedByName: names.get(rule.updatedBy) ?? null })),
    devicesWithoutRule: missing.map((m) => m.device),
    monthVolumes: volumes.map((v) => ({ volumeGroup: v.volumeGroup, units: num(v.units) })),
  };
};

// The rule for a device on a day, or null.
export const findRule = async (device, day) => {
  const rule = await CommissionRule.findOne({ where: { device, fromDate: { [Op.lte]: day } }, order: [['fromDate', 'DESC']], raw: true });
  return rule && plainRule(rule);
};

export const saveRule = (rule, updatedBy) => CommissionRule.upsert({ ...rule, updatedBy });

// ── Teams ──
// Saves a seller's role, champion and TC from a date on.
// Returns what is wrong, or null.
export const saveTeam = async (team, updatedBy) => {
  for (const [id, role] of [[team.championId, 'champion'], [team.tcId, 'tc']]) {
    if (id && !(await SellerTeam.count({ where: { userId: id, role } }))) return `${id} is not recorded as a ${role}. Set that role first.`;
  }
  await SellerTeam.upsert({ ...team, updatedBy });
  return null;
};

// ── Old percentage rates ── kept for the record
export const listRates = async () => {
  const rows = await select(
    `SELECT r.id, r.agentRate, r.ddinRate, r.createdAt, COALESCE(u.name, u.username) createdByName
     FROM macyemacye_commission_rates r LEFT JOIN macyemacye_dashboard_users u ON u.id = r.createdBy
     ORDER BY r.id DESC LIMIT 20`,
  );
  return rows.map((r) => ({ ...r, agentRate: num(r.agentRate), ddinRate: num(r.ddinRate) }));
};

// ── List ──
// range is null for all dates. Totals follow every filter except status,
// so the figures per status stay visible while one status is selected.
export const listCommissions = async (range, { agentId, status, role, search, page, size }) => {
  const where = ['s.isMock = :isMock'];
  const r = { isMock: useMock, limit: size, offset: (page - 1) * size };
  if (range) { where.push('s.onboardDate >= :start AND s.onboardDate < :end'); r.start = utcSql(range.start); r.end = utcSql(range.end); }
  if (agentId) { where.push('c.agentId = :agentId'); r.agentId = agentId; }
  if (role) { where.push('c.role = :role'); r.role = role; }
  if (search) {
    where.push(`(s.msisdn LIKE :search OR s.firstName LIKE :search OR s.lastName LIKE :search OR s.imei LIKE :search
      OR s.repName LIKE :search OR a.name LIKE :search OR a.username LIKE :search OR c.note LIKE :search)`);
    r.search = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  }
  const from = `FROM macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
    ${TEAM_JOIN}
    LEFT JOIN macyemacye_agents a ON a.agentId = c.agentId
    LEFT JOIN macyemacye_dashboard_users u ON u.id = c.statusBy WHERE ${where.join(' AND ')}`;
  if (status) r.status = status;
  const [groups, rows] = await Promise.all([
    select(`SELECT c.status, COUNT(*) count, SUM(c.agentAmount) agentAmount, SUM(c.ddinAmount) ddinAmount ${from} GROUP BY c.status`, r),
    select(`SELECT c.id, c.saleId, c.role, s.agentId sellerId, t.role sellerRole, c.agentId, a.name agentName, a.username agentUsername, s.repName, s.onboardDate,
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
      ...c, saleTotal: num(c.saleTotal),
      // Set only on commissions from before the fixed amounts.
      agentRate: c.agentRate === null ? null : num(c.agentRate), ddinRate: c.ddinRate === null ? null : num(c.ddinRate),
      agentAmount: num(c.agentAmount), ddinAmount: num(c.ddinAmount),
    })),
  };
};

// One row per person paid, the most owed first. Commissions without an agent are one row with agentId null.
export const listPeople = async (range, { search, page, size }) => {
  const where = ['s.isMock = :isMock'];
  const r = { isMock: useMock, limit: size, offset: (page - 1) * size };
  if (range) { where.push('s.onboardDate >= :start AND s.onboardDate < :end'); r.start = utcSql(range.start); r.end = utcSql(range.end); }
  if (search) {
    where.push(`(CAST(c.agentId AS CHAR) = :exact OR a.name LIKE :search OR a.username LIKE :search OR (c.role = 'seller' AND s.repName LIKE :search))`);
    r.exact = search;
    r.search = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  }
  const from = `FROM macyemacye_commissions c JOIN macyemacye_sales s ON s.id = c.saleId
    LEFT JOIN macyemacye_agents a ON a.agentId = c.agentId WHERE ${where.join(' AND ')}`;
  // The status names are fixed in the code, never user input.
  const perStatus = COMMISSION_STATUSES.map((name) =>
    `SUM(c.status = '${name}') ${name}Count, SUM(IF(c.status = '${name}', c.agentAmount, 0)) ${name}Amount`).join(', ');
  const [[{ total }], rows] = await Promise.all([
    select(`SELECT COUNT(*) total FROM (SELECT 1 ${from} GROUP BY c.agentId) people`, r),
    select(`SELECT c.agentId, MAX(a.name) name, MAX(a.username) username, MAX(IF(c.role = 'seller', s.repName, NULL)) repName,
              GROUP_CONCAT(DISTINCT c.role ORDER BY c.role) roles, MAX(c.paidAt) lastPaidAt, ${perStatus}
            ${from} GROUP BY c.agentId
            ORDER BY SUM(IF(c.status IN ('unpaid', 'pending'), c.agentAmount, 0)) DESC, c.agentId LIMIT :limit OFFSET :offset`, r),
  ]);
  return {
    total: num(total),
    people: rows.map((p) => ({
      agentId: p.agentId, name: p.name, username: p.username, repName: p.repName, roles: p.roles.split(','), lastPaidAt: p.lastPaidAt,
      ...Object.fromEntries(COMMISSION_STATUSES.map((name) => [name, { count: num(p[`${name}Count`]), amount: num(p[`${name}Amount`]) }])),
    })),
  };
};

// ── Payment status ──
// Changes all the given commissions or none. The rows are locked, so two people
// cannot both mark the same commission as paid. Returns { error, httpStatus } or { updated }.
export const changeStatus = async (ids, status, note, user) => {
  let ddinChanges = false;
  const result = await sequelize.transaction(async (transaction) => {
    const rows = await Commission.findAll({ where: { id: ids }, order: [['id', 'ASC']], lock: transaction.LOCK.UPDATE, transaction });
    if (rows.length !== ids.length) return { httpStatus: 404, error: 'Commission not found. Refresh the page and try again.' };
    for (const row of rows) {
      const problem = statusProblem(row, status, { role: user.role, note });
      if (problem) return { httpStatus: 409, error: `Commission #${row.id} ${problem}. Nothing was changed.` };
    }
    ddinChanges = status === 'rejected' || rows.some((row) => row.status === 'rejected');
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
  // A rejected amount goes to DDIN, and back when the rejection is undone.
  if (ddinChanges) await applyChanges();
  return result;
};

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
