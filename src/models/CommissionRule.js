import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

// A new object each time: Sequelize writes the column name into it.
const amount = () => ({ type: DataTypes.DECIMAL(18, 2), allowNull: false });

const CommissionRule = sequelize.define('CommissionRule', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  device: { type: DataTypes.STRING(100), allowNull: false, unique: 'uq_macyemacye_commission_rules' },
  fromDate: { type: DataTypes.DATEONLY, allowNull: false, unique: 'uq_macyemacye_commission_rules' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false },
  tierLimit: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  tierMode: { type: DataTypes.STRING(10), allowNull: false },
  volumeGroup: { type: DataTypes.STRING(100), allowNull: false },
  ddinUpTo: amount(),
  ddinAbove: amount(),
  sellerAmount: amount(),
  championAmount: amount(),
  tcAmount: amount(),
  tcOnChampionSale: amount(),
  updatedBy: DataTypes.BIGINT.UNSIGNED,
}, { tableName: 'macyemacye_commission_rules' });

export default CommissionRule;
