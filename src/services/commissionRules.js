// Checks for what an admin may save. The rules themselves are in macyemacye_commission_rules.
export const SELLER_ROLES = ['agent', 'champion', 'tc'];
// Why someone is paid for a sale.
export const PAID_AS = ['seller', 'champion', 'tc'];
export const TIER_MODES = ['all', 'extra'];
export const AMOUNT_FIELDS = ['ddinUpTo', 'ddinAbove', 'sellerAmount', 'championAmount', 'tcAmount', 'tcOnChampionSale'];

const isId = (v) => Number.isSafeInteger(v) && v > 0;
const isDay = (v) => {
  const date = new Date(`${v}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === v;
};
const isName = (v) => typeof v === 'string' && v.length > 0 && v.length <= 100 && v === v.trim();

// Returns what is wrong with a commission rule, or null.
export const ruleProblem = (rule) => {
  if (!isName(rule.device)) return 'Give the device name, as it appears in the sales.';
  if (!isDay(rule.fromDate)) return 'fromDate must be a date like 2026-12-01.';
  if (typeof rule.isActive !== 'boolean') return 'isActive must be true or false.';
  if (!isName(rule.volumeGroup)) return 'volumeGroup must be a name of up to 100 characters.';
  if (!TIER_MODES.includes(rule.tierMode)) return `tierMode must be one of: ${TIER_MODES.join(', ')}.`;
  if (!Number.isSafeInteger(rule.tierLimit) || rule.tierLimit < 0 || rule.tierLimit > 1e9) return 'tierLimit must be a whole number of units.';
  for (const field of AMOUNT_FIELDS) {
    const v = rule[field];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9 || Number(v.toFixed(2)) !== v) return `${field} must be an amount in RWF, 0 or more, with at most 2 decimals.`;
  }
  const mostPaid = rule.sellerAmount + Math.max(rule.championAmount + rule.tcAmount, rule.tcOnChampionSale);
  if (mostPaid > Math.min(rule.ddinUpTo, rule.ddinAbove)) return `The commissions add up to ${mostPaid}, more than DDIN receives per device.`;
  return null;
};

// Returns what is wrong with a team entry, or null.
export const teamProblem = ({ userId, role, championId, tcId, fromDate }) => {
  if (!isId(userId)) return 'Invalid agent ID.';
  if (!SELLER_ROLES.includes(role)) return `Role must be one of: ${SELLER_ROLES.join(', ')}.`;
  if ([championId, tcId].some((id) => id !== null && !isId(id))) return 'championId and tcId must be DDIN IDs or null.';
  if (championId && role !== 'agent') return 'Only an agent can have a champion.';
  if (tcId && role === 'tc') return 'A TC cannot have a TC.';
  if (championId === userId || tcId === userId || (championId && championId === tcId)) return 'The agent, champion and TC must be different people.';
  if (!isDay(fromDate)) return 'fromDate must be a date like 2026-12-01.';
  return null;
};

// What DDIN receives per sale: a Map of saleId to amount. Rows must be oldest first.
// Devices with the same volumeGroup are counted together per month.
// tierMode all: the higher amount is for every unit of the month. extra: only for units after the limit.
export const ddinReceives = (rows) => {
  const groupOf = (row) => `${row.month}|${row.volumeGroup}`;
  const units = new Map();
  const positions = rows.map((row) => {
    const position = (units.get(groupOf(row)) ?? 0) + 1;
    units.set(groupOf(row), position);
    return position;
  });
  return new Map(rows.map((row, i) => {
    const count = row.tierMode === 'extra' ? positions[i] : units.get(groupOf(row));
    return [row.saleId, Number(count > row.tierLimit ? row.ddinAbove : row.ddinUpTo)];
  }));
};
