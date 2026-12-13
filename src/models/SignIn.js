import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const SignIn = sequelize.define('SignIn', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  agentId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  mode: { type: DataTypes.STRING(20), allowNull: false },
}, { tableName: 'macyemacye_sign_ins', updatedAt: false });

export default SignIn;
