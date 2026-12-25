import crypto from 'crypto';
import axios from 'axios';
import { QueryTypes } from 'sequelize';
import sequelize from '../db/config.js';
import config from '../config/index.js';
import { utcSql } from '../utils/request.js';
import SaleNotification, { NOTIFICATION_STATUSES } from '../models/SaleNotification.js';

const { useMock } = config.intelligra;
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

const { url, key, target } = config.notifications;
const MAX_ATTEMPTS = 5;
const BATCH = 200;
// A phone the third party has not registered yet may be registered later, so keep trying it for longer.
const NOT_REGISTERED = 'Phone not registered';
const REGISTRATION_RETRY_HOURS = 1;
const REGISTRATION_WAIT_DAYS = 7;

// Gives every sale a pending notification for the current target. Never changes an existing one,
// so a sale that was already sent stays sent. Safe to run again.
export const queueNotifications = () => sequelize.query(
  `INSERT INTO macyemacye_sale_notifications (saleId, target, status, createdAt, updatedAt)
   SELECT s.id, :target, 'pending', UTC_TIMESTAMP(), UTC_TIMESTAMP()
   FROM macyemacye_sales s
   LEFT JOIN macyemacye_sale_notifications n ON n.saleId = s.id AND n.target = :target
   WHERE n.id IS NULL AND s.isMock = :isMock
   ON DUPLICATE KEY UPDATE saleId = VALUES(saleId)`,
  { replacements: { target, isMock: useMock } },
);

const amount = (v) => (v === null ? null : Number(v));

// The third party refuses an empty username. We only know it once the agent has opened Macye Macye.
const usernameOf = (row) => row.agentUsername || (row.agentId ? `agent-${row.agentId}` : null);

// What the third party receives. The customer's national ID is left out on purpose.
// notificationId is the same on every retry, so the receiver can recognise a repeat.
export const buildPayload = (row) => ({
  notificationId: row.id,
  attempt: row.attempts + 1,
  agent: { id: row.agentId, name: row.agentName ?? row.repName, username: usernameOf(row) },
  customer: { firstName: row.firstName, lastName: row.lastName, msisdn: row.msisdn },
  sale: {
    id: row.saleId, onboardDate: row.onboardDate, deviceName: row.deviceName, imei: row.imei, loanTitle: row.loanTitle,
    downPayment: amount(row.downPayment), loanAmount: amount(row.loanAmount),
    storeName: row.storeName, storeAddress: row.storeAddress, repName: row.repName,
  },
});

// The third party checks these headers. The secret signs the request and is never sent.
// Signed text: "<timestamp in seconds>.<body exactly as sent>".
export const signedHeaders = (body, secret, now = new Date()) => {
  const headers = { 'Content-Type': 'application/json' };
  if (!secret) return headers;
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { ...headers, 'X-Phone-Timestamp': timestamp, 'X-Phone-Signature': `sha256=${signature}` };
};

// The short text to save for a failed call. Their reason is kept, with long numbers (phone, IMEI, ID) hidden.
// Once a sale waits for registration it keeps that label, so another error in between does not end the wait.
export const describeFailure = (error, previousError) => {
  const { status, data } = error.response ?? {};
  const reason = typeof data?.error === 'string' ? data.error.replace(/\d{6,}/g, '***').slice(0, 200) : '';
  const text = status ? `The API answered ${status}${reason && `: ${reason}`}` : `No answer (${error.code || 'unknown'})`;
  const notRegistered = status === 404 && data?.status === 'REJECTED' && /no registered phone/i.test(reason);
  return notRegistered || previousError?.startsWith(NOT_REGISTERED) ? `${NOT_REGISTERED}. ${text}` : text;
};

// Sends what is pending, and what failed fewer than MAX_ATTEMPTS times. Least tried first.
// Sales waiting for registration are tried every hour instead, for 7 days after they were queued.
// Stops when the API does not answer at all; the next sync goes on from there.
export const sendNotifications = async () => {
  const result = { sent: 0, failed: 0 };
  if (!url) return result;
  const rows = await select(
    `SELECT n.id, n.attempts, n.lastError, n.saleId, s.agentId, a.name agentName, a.username agentUsername, s.firstName, s.lastName, s.msisdn,
       s.onboardDate, s.deviceName, s.imei, s.loanTitle, s.downPayment, s.loanAmount, s.storeName, s.storeAddress, s.repName
     FROM macyemacye_sale_notifications n JOIN macyemacye_sales s ON s.id = n.saleId
     LEFT JOIN macyemacye_agents a ON a.agentId = s.agentId
     WHERE n.target = :target AND n.status IN ('pending', 'failed') AND s.isMock = :isMock
       AND CASE WHEN n.lastError LIKE :notRegistered
         THEN n.lastAttemptAt <= UTC_TIMESTAMP() - INTERVAL :retryHours HOUR AND n.createdAt > UTC_TIMESTAMP() - INTERVAL :waitDays DAY
         ELSE n.attempts < :max END
     ORDER BY n.attempts, n.id LIMIT :limit`,
    {
      target, max: MAX_ATTEMPTS, isMock: useMock, limit: BATCH, notRegistered: `${NOT_REGISTERED}%`,
      retryHours: REGISTRATION_RETRY_HOURS, waitDays: REGISTRATION_WAIT_DAYS,
    },
  );
  for (const row of rows) {
    const now = new Date();
    const change = { attempts: row.attempts + 1, lastAttemptAt: now };
    let answered = true;
    try {
      const body = JSON.stringify(buildPayload(row));
      // A Buffer, so axios sends exactly the bytes that were signed.
      const { status } = await axios.post(url, Buffer.from(body), {
        headers: signedHeaders(body, key, now), timeout: 10000, maxRedirects: 0,
      });
      Object.assign(change, { status: 'sent', responseCode: status, lastError: null, sentAt: now });
      result.sent += 1;
    } catch (error) {
      answered = Boolean(error.response);
      // Short text only: the full error contains the key and customer details.
      Object.assign(change, {
        status: 'failed', responseCode: error.response?.status ?? null,
        lastError: describeFailure(error, row.lastError),
      });
      result.failed += 1;
    }
    await SaleNotification.update(change, { where: { id: row.id } });
    if (!answered) break;
  }
  return result;
};

// Notifications of the current target. range is null for all dates. The summary ignores the status filter.
export const listNotifications = async (range, { status, page, size }) => {
  const r = { isMock: useMock, target, status, limit: size, offset: (page - 1) * size, start: range && utcSql(range.start), end: range && utcSql(range.end) };
  const from = `FROM macyemacye_sale_notifications n JOIN macyemacye_sales s ON s.id = n.saleId
    LEFT JOIN macyemacye_agents a ON a.agentId = s.agentId
    WHERE n.target = :target AND s.isMock = :isMock ${range ? 'AND s.onboardDate >= :start AND s.onboardDate < :end' : ''}`;
  const [groups, notifications] = await Promise.all([
    select(`SELECT n.status, COUNT(*) count ${from} GROUP BY n.status`, r),
    select(`SELECT n.id, n.saleId, n.target, n.status, n.attempts, n.responseCode, n.lastError, n.lastAttemptAt, n.sentAt,
              s.onboardDate, s.agentId, COALESCE(a.name, s.repName) agentName, s.msisdn, s.firstName, s.lastName, s.deviceName, s.imei
            ${from} ${status ? 'AND n.status = :status' : ''}
            ORDER BY s.onboardDate DESC, n.id DESC LIMIT :limit OFFSET :offset`, r),
  ]);
  const summary = Object.fromEntries(NOTIFICATION_STATUSES.map((name) => [name, Number(groups.find((g) => g.status === name)?.count || 0)]));
  const total = status ? summary[status] : Object.values(summary).reduce((a, b) => a + b, 0);
  return { total, summary, notifications };
};
