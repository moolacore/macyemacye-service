import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const Agent = sequelize.define('Agent', {
  agentId: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true },
  name: DataTypes.STRING,
  username: DataTypes.STRING,
  agentCategory: DataTypes.STRING(100),
  lastSignInAt: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'macyemacye_agents' });

export default Agent;
