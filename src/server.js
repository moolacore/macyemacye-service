import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import config from './config/index.js';
import swaggerDocument from './docs/openapi.js';
import logger from './utils/logger.js';
import errorHandler from './middleware/errorHandler.js';
import macyemacyeRouter from './routes/macyemacye-routes.js';
import adminRouter from './routes/admin-routes.js';
import { startSalesSyncJob } from './jobs/salesSyncJob.js';

const app = express();
app.use(helmet());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'macyemacye-service', timestamp: new Date().toISOString() });
});
app.get('/openapi.json', (_req, res) => {
  res.json(swaggerDocument);
});
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.use('/api/macyemacye-admin', adminRouter);
app.use('/api/macyemacye', macyemacyeRouter);
app.use(errorHandler);

app.listen(config.port, (error) => {
  if (error) {
    logger.error('Could not start', { error: error.message });
    process.exit(1);
  }
  logger.info(`macyemacye-service running on port ${config.port}`, {
    signIn: config.intelligra.linkSecret ? 'signed' : 'typed',
    sales: config.intelligra.useMock ? 'mock' : 'real',
  });
  startSalesSyncJob();
});
