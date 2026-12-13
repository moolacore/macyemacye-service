import Agent from '../models/Agent.js';
import SignIn from '../models/SignIn.js';
import logger from '../utils/logger.js';

// A database problem must not stop the agent from signing in.
// The link and its signature are never saved. Returns whether it was saved.
export const recordSignIn = async (agent, mode) => {
  try {
    await Agent.upsert({ ...agent, lastSignInAt: new Date() });
    await SignIn.create({ agentId: agent.agentId, mode });
    return true;
  } catch (error) {
    logger.error('Could not record sign-in', { agentId: agent.agentId, error: error.parent?.code || error.message });
    return false;
  }
};
