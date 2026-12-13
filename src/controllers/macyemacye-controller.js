import crypto from 'crypto';
import config from '../config/index.js';
import { buildSignIn } from '../services/signInService.js';
import { recordSignIn } from '../services/signInLogService.js';
import { getAgentSalesSummary, listAgentSales } from '../services/salesService.js';
import { APP_STEPS, cleanAppDetail, isFlowId, logStep } from '../services/stepLogService.js';
import { getAgentCommissionSummary } from '../services/commissionService.js';
import { toInt } from '../utils/request.js';

// The Intelligra agent ID for a login: the token's ID, unless AGENT_ID_ALIASES maps it.
const intelligraAgentId = (agentId) => config.agentAliases.get(Number(agentId)) ?? agentId;

// The agent ID always comes from the login token, never from the request.
// The flow ID ties together every step of this sign-in, including the app's.
export const getSignIn = async (req, res) => {
  const flowId = crypto.randomUUID();
  const { agentId } = req;
  await logStep({ flowId, agentId, step: 'sign_in_requested' });
  const userId = intelligraAgentId(agentId);
  const signIn = buildSignIn(userId, config.intelligra);
  await logStep({ flowId, agentId, step: 'sign_in_built', detail: { mode: signIn.mode, userId } });
  const saved = await recordSignIn(req.agent, signIn.mode);
  await logStep({ flowId, agentId, step: 'sign_in_recorded', status: saved ? 'ok' : 'failed' });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { ...signIn, flowId } });
};

// Steps that happen in the browser, which this service cannot see itself.
export const postStep = async (req, res) => {
  const { flowId, step, detail } = req.body ?? {};
  const clean = cleanAppDetail(step, detail, req.agentId);
  if (!isFlowId(flowId) || !APP_STEPS.includes(step) || clean === undefined) {
    return res.status(400).json({ success: false, message: 'Invalid step.' });
  }
  await logStep({ flowId, agentId: req.agentId, source: 'app', step, detail: clean });
  res.status(201).json({ success: true });
};

export const getMySales = async (req, res) => {
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, 100);
  const salesAgentId = intelligraAgentId(req.agentId);
  const { rows, count } = await listAgentSales(salesAgentId, { page, size });
  await logStep({ agentId: req.agentId, step: 'sales_listed', detail: { page, size, total: count, salesAgentId } });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, total: count, sales: rows } });
};

export const getMySalesSummary = async (req, res) => {
  const salesAgentId = intelligraAgentId(req.agentId);
  const [summary, commissions] = await Promise.all([getAgentSalesSummary(salesAgentId), getAgentCommissionSummary(salesAgentId)]);
  await logStep({ agentId: req.agentId, step: 'sales_summary', detail: { salesAgentId, devicesSold: summary.devicesSold } });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { ...summary, commissions } });
};
