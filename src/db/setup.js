// Creates the database and any missing tables. Safe to run again.
import fs from 'fs';
import mysql from 'mysql2/promise';
import '../config/index.js';

const { DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME } = process.env;
const connection = await mysql.createConnection({
  host: DB_HOST, port: Number(DB_PORT) || 3306, user: DB_USER, password: DB_PASS, multipleStatements: true,
});
try {
  const name = mysql.escapeId(DB_NAME);
  await connection.query(`CREATE DATABASE IF NOT EXISTS ${name} CHARACTER SET utf8mb4; USE ${name};`);
  await connection.query(fs.readFileSync(new URL('../../table.sql', import.meta.url), 'utf8'));
  // Databases from before fixed commissions: allow several commissions per sale, without percentages.
  const [roleColumn] = await connection.query("SHOW COLUMNS FROM macyemacye_commissions LIKE 'role'");
  if (!roleColumn.length) {
    await connection.query(`ALTER TABLE macyemacye_commissions
      ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'seller' COMMENT 'Paid as: seller, champion or tc' AFTER saleId,
      MODIFY agentRate DECIMAL(5,2) DEFAULT NULL, MODIFY ddinRate DECIMAL(5,2) DEFAULT NULL,
      DROP KEY uq_macyemacye_commissions_sale, ADD UNIQUE KEY uq_macyemacye_commissions_sale (saleId, role)`);
  }
  const [tables] = await connection.query('SHOW TABLES');
  console.log(`${DB_NAME}:`, tables.flatMap(Object.values).join(', '));
} finally {
  await connection.end();
}
