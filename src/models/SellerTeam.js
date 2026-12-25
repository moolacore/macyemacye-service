import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const SellerTeam = sequelize.define('SellerTeam', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: 'uq_macyemacye_seller_teams' },
  fromDate: { type: DataTypes.DATEONLY, allowNull: false, unique: 'uq_macyemacye_seller_teams' },
  role: { type: DataTypes.STRING(20), allowNull: false },
  championId: DataTypes.BIGINT.UNSIGNED,
  tcId: DataTypes.BIGINT.UNSIGNED,
  updatedBy: DataTypes.BIGINT.UNSIGNED,
}, { tableName: 'macyemacye_seller_teams' });

export default SellerTeam;
