import { userFromToken } from '../services/dashboardAuthService.js';

// Checks the dashboard's own sign-in token (not a DDIN login). Sets req.dashboardUser.
// A user on a temporary password may only read /me and change the password.
export const authenticateDashboard = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  const user = token && await userFromToken(token);
  if (!user) {
    return res.status(401).json({ success: false, code: 'SIGN_IN_REQUIRED', message: 'Please sign in to the Macye Macye dashboard.' });
  }
  req.dashboardUser = user;
  const allowedBeforeChange = ['/me', '/auth/change-password'];
  if (user.mustChangePassword && !allowedBeforeChange.includes(req.path)) {
    return res.status(403).json({ success: false, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Change your temporary password first.' });
  }
  next();
};

export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.dashboardUser.role)) {
    return res.status(403).json({ success: false, message: 'Your role cannot do this.' });
  }
  next();
};
