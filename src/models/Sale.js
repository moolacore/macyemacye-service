import { DataTypes } from 'sequelize';
import sequelize from '../db/config.js';

const Sale = sequelize.define('Sale', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  saleKey: { type: DataTypes.CHAR(64), allowNull: false, unique: 'uq_macyemacye_sales_key' },
  isMock: { type: DataTypes.BOOLEAN, allowNull: false, unique: 'uq_macyemacye_sales_key' },
  agentId: DataTypes.BIGINT.UNSIGNED,
  msisdn: DataTypes.STRING(20),
  firstName: DataTypes.STRING,
  lastName: DataTypes.STRING,
  nationalId: DataTypes.STRING(50),
  onboardDate: DataTypes.DATE(3),
  downPayment: DataTypes.DECIMAL(18, 2),
  loanTitle: DataTypes.STRING,
  loanAmount: DataTypes.DECIMAL(18, 2),
  deviceName: DataTypes.STRING,
  imei: DataTypes.STRING(50),
  storeName: DataTypes.STRING,
  storeAddress: DataTypes.STRING(500),
  repName: DataTypes.STRING,
}, { tableName: 'macyemacye_sales' });

export default Sale;
