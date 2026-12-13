import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const CommissionRate = sequelize.define('CommissionRate', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  agentRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  ddinRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  createdBy: DataTypes.BIGINT.UNSIGNED,
  createdAt: DataTypes.DATE(3),
}, { tableName: 'macyemacye_commission_rates', updatedAt: false });

export default CommissionRate;
