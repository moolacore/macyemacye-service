import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

export const NOTIFICATION_STATUSES = ['pending', 'sent', 'failed'];

const SaleNotification = sequelize.define('SaleNotification', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  saleId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: 'uq_macyemacye_sale_notifications' },
  target: { type: DataTypes.STRING(50), allowNull: false, unique: 'uq_macyemacye_sale_notifications' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  attempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  responseCode: DataTypes.SMALLINT.UNSIGNED,
  lastError: DataTypes.STRING(500),
  lastAttemptAt: DataTypes.DATE,
  sentAt: DataTypes.DATE,
}, { tableName: 'macyemacye_sale_notifications' });

export default SaleNotification;
