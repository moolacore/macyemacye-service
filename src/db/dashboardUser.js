// Creates a Macye Macye dashboard user, or gives an existing one a new temporary
// password. Prints the temporary password once; it must be changed at first sign-in.
//   npm run dashboard:user -- <username> <admin|finance|viewer> ["Full name"]
import sequelize from './config.js';
import DashboardUser, { DASHBOARD_ROLES } from '../models/DashboardUser.js';
import { USERNAME_RE, setPassword, temporaryPassword } from '../services/dashboardAuthService.js';

const [usernameArg = '', role, name] = process.argv.slice(2);
const username = usernameArg.trim().toLowerCase();
if (!USERNAME_RE.test(username) || !DASHBOARD_ROLES.includes(role)) {
  console.error(`Usage: npm run dashboard:user -- <username> <${DASHBOARD_ROLES.join('|')}> ["Full name"]`);
  process.exit(1);
}
try {
  let user = await DashboardUser.findOne({ where: { username } });
  const created = !user;
  if (created) user = DashboardUser.build({ username, role, name: name || null, passwordHash: 'pending', passwordChangedAt: new Date() });
  else await user.update({ role, isActive: true, ...(name ? { name } : {}) });
  const password = temporaryPassword();
  await setPassword(user, password, { temporary: true });
  console.log(`${created ? 'Created' : 'Reset'} ${username} (${role}). Temporary password: ${password}`);
} finally {
  await sequelize.close();
}
