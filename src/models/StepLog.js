import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const StepLog = sequelize.define('StepLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  flowId: DataTypes.CHAR(36),
  agentId: DataTypes.BIGINT.UNSIGNED,
  source: { type: DataTypes.STRING(10), allowNull: false },
  step: { type: DataTypes.STRING(50), allowNull: false },
  status: { type: DataTypes.STRING(10), allowNull: false },
  detail: DataTypes.JSON,
}, { tableName: 'macyemacye_step_logs', updatedAt: false });

export default StepLog;
