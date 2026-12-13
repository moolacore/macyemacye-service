import logger from '../utils/logger.js';
import { logStep } from '../services/stepLogService.js';

// eslint-disable-next-line no-unused-vars
const errorHandler = async (err, req, res, next) => {
  const error = err.parent?.code || err.message;
  logger.error('Request failed', { path: req.path, error });
  await logStep({
    agentId: req.agentId ?? null,
    step: 'request_failed',
    status: 'failed',
    detail: { method: req.method, path: req.path, error: String(error).slice(0, 300) },
  });
  res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
};

export default errorHandler;
