import cron from 'node-cron';
import config from '../config/index.js';
import logger from '../utils/logger.js';
import SyncRun from '../models/SyncRun.js';
import { syncSales } from '../services/salesService.js';
import { sendNotifications } from '../services/notificationService.js';
import { logStep } from '../services/stepLogService.js';

let running = false;

// Short text only: the full axios error contains the sales key, and a full
// database error contains customer details.
const shortError = (error) =>
  error.response ? `Intelligra returned ${error.response.status}` : error.parent?.code || error.code || error.message;

const run = async () => {
  if (running) return;
  running = true;
  const result = { isMock: config.intelligra.useMock, startedAt: new Date(), received: 0 };
  await logStep({ step: 'sync_started', detail: { isMock: result.isMock } });
  try {
    result.received = await syncSales();
    result.status = 'success';
    await logStep({ step: 'sync_finished', detail: { isMock: result.isMock, received: result.received } });
  } catch (error) {
    result.status = 'failed';
    result.errorMessage = String(shortError(error)).slice(0, 500);
    await logStep({ step: 'sync_failed', status: 'failed', detail: { isMock: result.isMock, error: result.errorMessage } });
  }
  // On its own, so sales already saved are sent even when Intelligra is down.
  try {
    const { sent, failed } = await sendNotifications();
    if (sent || failed) await logStep({ step: 'notifications_sent', status: failed ? 'failed' : 'ok', detail: { sent, failed } });
  } catch (error) {
    logger.error('Could not send notifications', { error: shortError(error) });
  }
  try {
    await SyncRun.create({ ...result, finishedAt: new Date() });
  } catch (error) {
    logger.error('Could not record sync', { error: shortError(error) });
  } finally {
    running = false;
  }
};

export const startSalesSyncJob = () => {
  cron.schedule(config.syncCron, run);
  run();
};
