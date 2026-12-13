import crypto from 'crypto';
import { promisify } from 'util';
import jwt from 'jsonwebtoken';
import config from '../config/index.js';
import DashboardUser from '../models/DashboardUser.js';

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const TOKEN_HOURS = 8;
const TOKEN_TYPE = 'macye_dashboard';

export const MIN_PASSWORD_LENGTH = 10;
export const USERNAME_RE = /^[a-z0-9._-]{3,50}$/;

// "scrypt$<salt hex>$<hash hex>"
export const hashPassword = async (password) => {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
};

export const verifyPassword = async (password, stored) => {
  const [scheme, saltHex, hashHex] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
};

// Readable temporary password: 14 characters, no look-alikes (0/O, 1/l/I).
export const temporaryPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(14), (b) => chars[b % chars.length]).join('');
};

export const passwordProblem = (password, username) => {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > 200) return 'Use at most 200 characters.';
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return 'Use letters and numbers.';
  if (username && password.toLowerCase().includes(username.toLowerCase())) return 'Do not put your username in the password.';
  return null;
};

export const signDashboardToken = (user) =>
  jwt.sign({ sub: String(user.id), role: user.role, typ: TOKEN_TYPE }, config.dashboardJwtSecret, { expiresIn: `${TOKEN_HOURS}h` });

// Returns the user for a valid token, or null. Refuses tokens of removed users
// and tokens issued before the last password change.
export const userFromToken = async (token) => {
  let payload;
  try {
    payload = jwt.verify(token, config.dashboardJwtSecret);
  } catch {
    return null;
  }
  if (payload.typ !== TOKEN_TYPE) return null;
  const user = await DashboardUser.findByPk(payload.sub);
  if (!user || !user.isActive) return null;
  if (payload.iat * 1000 < Math.floor(user.passwordChangedAt.getTime() / 1000) * 1000) return null;
  return user;
};

// { user } on success, or { error, status }.
export const login = async (username, password) => {
  const fail = { error: 'Wrong username or password.', status: 401 };
  if (typeof username !== 'string' || typeof password !== 'string') return fail;
  const user = await DashboardUser.findOne({ where: { username: username.trim().toLowerCase() } });
  if (!user || !user.isActive) {
    await hashPassword(password); // Same time as a real check, so usernames cannot be guessed by timing.
    return fail;
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return { error: `Too many wrong passwords. Try again after ${LOCK_MINUTES} minutes, or ask an admin to reset your password.`, status: 423 };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const failedLogins = user.failedLogins + 1;
    const locked = failedLogins >= MAX_FAILED_LOGINS;
    await user.update({ failedLogins: locked ? 0 : failedLogins, lockedUntil: locked ? new Date(Date.now() + LOCK_MINUTES * 60000) : null });
    return fail;
  }
  await user.update({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() });
  return { user };
};

// set + save (not update): on a new, unsaved user, update() would insert only the
// changed columns and leave out the username.
export const setPassword = async (user, password, { temporary }) => {
  user.set({
    passwordHash: await hashPassword(password),
    mustChangePassword: temporary,
    // Whole seconds, as stored by MySQL, so the token check compares like with like.
    passwordChangedAt: new Date(Math.floor(Date.now() / 1000) * 1000),
    failedLogins: 0,
    lockedUntil: null,
  });
  return user.save();
};
