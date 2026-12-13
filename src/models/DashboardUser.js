import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

export const DASHBOARD_ROLES = ['admin', 'finance', 'viewer'];

const DashboardUser = sequelize.define('DashboardUser', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  username: { type: DataTypes.STRING(100), allowNull: false, unique: 'uq_macyemacye_dashboard_users_username' },
  name: DataTypes.STRING,
  email: DataTypes.STRING,
  role: { type: DataTypes.STRING(20), allowNull: false },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  mustChangePassword: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  passwordChangedAt: { type: DataTypes.DATE, allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  failedLogins: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  lockedUntil: DataTypes.DATE,
  lastLoginAt: DataTypes.DATE,
  createdBy: DataTypes.BIGINT.UNSIGNED,
}, { tableName: 'macyemacye_dashboard_users' });

export default DashboardUser;
