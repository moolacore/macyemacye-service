import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';
import Sale from './Sale.js';

export const COMMISSION_STATUSES = ['unpaid', 'pending', 'paid', 'rejected'];

const Commission = sequelize.define('Commission', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  saleId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: 'uq_macyemacye_commissions_sale' },
  role: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'seller', unique: 'uq_macyemacye_commissions_sale' },
  agentId: DataTypes.BIGINT.UNSIGNED,
  saleTotal: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
  agentRate: DataTypes.DECIMAL(5, 2),
  ddinRate: DataTypes.DECIMAL(5, 2),
  agentAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
  ddinAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'unpaid' },
  note: DataTypes.STRING,
  statusBy: DataTypes.BIGINT.UNSIGNED,
  statusAt: DataTypes.DATE,
  paidAt: DataTypes.DATE,
}, { tableName: 'macyemacye_commissions' });

// The seller's own commission. A champion's and TC's are separate rows.
Sale.hasOne(Commission, { scope: { role: 'seller' }, foreignKey: 'saleId', as: 'commission', constraints: false });

export default Commission;
