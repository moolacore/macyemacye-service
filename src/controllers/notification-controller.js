import { NOTIFICATION_STATUSES } from '../models/SaleNotification.js';
import { parseRange } from '../services/adminService.js';
import { listNotifications } from '../services/notificationService.js';
import { toInt } from '../utils/request.js';

export const getNotifications = async (req, res) => {
  const { from, to, status } = req.query;
  const range = from || to ? parseRange({ from, to }) : null;
  if ((from || to) && !range) return res.status(400).json({ success: false, message: 'Invalid date range.' });
  if (status && !NOTIFICATION_STATUSES.includes(status)) return res.status(400).json({ success: false, message: 'Unknown status.' });
  const page = toInt(req.query.page, 1, 100000);
  const size = toInt(req.query.size, 20, 100);
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { page, size, ...await listNotifications(range, { status, page, size }) } });
};
