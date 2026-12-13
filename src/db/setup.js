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
  const [tables] = await connection.query('SHOW TABLES');
  console.log(`${DB_NAME}:`, tables.flatMap(Object.values).join(', '));
} finally {
  await connection.end();
}
