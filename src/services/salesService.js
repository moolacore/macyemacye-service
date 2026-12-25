import axios from 'axios';
import { fn, col } from 'sequelize';
import config from '../config/index.js';
import Sale from '../models/Sale.js';
import Commission from '../models/Commission.js';
import { syncCommissions } from './commissionService.js';
import { queueNotifications } from './notificationService.js';
import { mapSale } from './saleMapper.js';

const { baseUrl, salesKey, useMock } = config.intelligra;

// Fields an agent may see. The customer's national ID is left out on purpose.
const VISIBLE_FIELDS = [
  'id', 'msisdn', 'firstName', 'lastName', 'onboardDate', 'downPayment',
  'loanTitle', 'loanAmount', 'deviceName', 'imei', 'repName',
];

export const fetchSales = async () => {
  const { data } = await axios.get(`${baseUrl}/ddin/sales`, {
    params: useMock ? { mock: 1 } : undefined,
    headers: { Authorization: `Bearer ${salesKey}` },
    timeout: 30000,
  });
  if (data?.success !== true || !Array.isArray(data.data)) {
    throw new Error(data?.message || 'Unexpected sales response from Intelligra');
  }
  return data.data;
};

// Intelligra returns every sale on every call. The unique key on saleKey + isMock
// turns repeats into updates, so nothing is saved twice.
export const syncSales = async () => {
  const rows = (await fetchSales()).map((s) => mapSale(s, useMock));
  if (rows.length) {
    const updateOnDuplicate = [...Object.keys(rows[0]).filter((k) => k !== 'saleKey' && k !== 'isMock'), 'updatedAt'];
    await Sale.bulkCreate(rows, { updateOnDuplicate });
  }
  await syncCommissions();
  await queueNotifications();
  return rows.length;
};

export const listAgentSales = (agentId, { page, size }) =>
  Sale.findAndCountAll({
    where: { agentId, isMock: useMock },
    attributes: VISIBLE_FIELDS,
    // The agent's own share only; DDIN's share is not shown to agents.
    include: [{ model: Commission, as: 'commission', attributes: ['agentRate', 'agentAmount', 'status', 'note', 'paidAt'] }],
    order: [['onboardDate', 'DESC'], ['id', 'DESC']],
    limit: size,
    offset: (page - 1) * size,
  });

// Dashboard figures for one agent, all from the saved sales. Intelligra's sales
// API has no inventory or pre-customer data, so those are not included.
export const getAgentSalesSummary = async (agentId) => {
  const where = { agentId, isMock: useMock };
  const [totals] = await Sale.findAll({
    where,
    attributes: [
      [fn('COUNT', col('id')), 'devicesSold'],
      [fn('COUNT', fn('DISTINCT', col('msisdn'))), 'customers'],
      [fn('COALESCE', fn('SUM', col('downPayment')), 0), 'downPayments'],
      [fn('COALESCE', fn('SUM', col('loanAmount')), 0), 'loanAmount'],
      [fn('MAX', col('onboardDate')), 'lastSaleAt'],
    ],
    raw: true,
  });
  const latest = await Sale.findOne({
    where,
    attributes: ['storeName', 'storeAddress'],
    order: [['onboardDate', 'DESC'], ['id', 'DESC']],
    raw: true,
  });
  return {
    store: latest ? { name: latest.storeName, address: latest.storeAddress } : null,
    devicesSold: Number(totals.devicesSold),
    customers: Number(totals.customers),
    // Decimals as text, the same as in the sales list.
    downPayments: String(totals.downPayments),
    loanAmount: String(totals.loanAmount),
    lastSaleAt: totals.lastSaleAt,
  };
};
