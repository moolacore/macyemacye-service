import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const SyncRun = sequelize.define('SyncRun', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  isMock: { type: DataTypes.BOOLEAN, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false },
  received: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  errorMessage: DataTypes.STRING(500),
  startedAt: { type: DataTypes.DATE, allowNull: false },
  finishedAt: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'macyemacye_sync_runs', timestamps: false });

export default SyncRun;
