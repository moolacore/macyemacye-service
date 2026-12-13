import StepLog from '../models/StepLog.js';
import logger from '../utils/logger.js';

// Steps the app (browser) may report. Anything else is refused.
export const APP_STEPS = ['form_shown', 'id_submitted', 'frame_loaded'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isFlowId = (value) => typeof value === 'string' && UUID.test(value);

// Saves one step to the database and to the log files. Never throws: a logging
// problem must not stop the agent. Callers may await it or fire and forget.
export const logStep = async ({ flowId = null, agentId = null, source = 'server', step, status = 'ok', detail = null }) => {
  const entry = { flowId, agentId, source, step, status, detail };
  (status === 'failed' ? logger.warn : logger.info)(`Step ${step}`, entry);
  try {
    await StepLog.create(entry);
  } catch (error) {
    logger.error('Could not save step log', { step, flowId, error: error.parent?.code || error.message });
  }
};

// Keeps only the fields each app step is allowed to carry.
export const cleanAppDetail = (step, detail, tokenAgentId) => {
  if (step !== 'id_submitted') return null;
  const submittedAgentId = Number(detail?.submittedAgentId);
  if (!Number.isSafeInteger(submittedAgentId) || submittedAgentId <= 0) return undefined;
  return { submittedAgentId, changed: submittedAgentId !== tokenAgentId };
};
