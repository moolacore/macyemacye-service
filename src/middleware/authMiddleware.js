import jwt from 'jsonwebtoken';
import config from '../config/index.js';

export const authenticateToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ success: false, message: 'Your session has expired. Please log in again.' });
  }

  const agentId = Number(decoded.id);
  if (!Number.isSafeInteger(agentId) || agentId <= 0) {
    return res.status(403).json({ success: false, message: 'Your account has no DDIN agent ID.' });
  }
  req.agentId = agentId;
  req.agent = {
    agentId,
    name: decoded.name ?? null,
    username: decoded.username ?? null,
    agentCategory: decoded.agentCategory ?? null,
  };
  next();
};
