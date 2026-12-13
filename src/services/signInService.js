import crypto from 'crypto';

const LINK_LIFETIME_SECONDS = 300;

export const sign = (userId, exp, secret) =>
  crypto.createHmac('sha256', secret).update(`${userId}.${exp}`).digest('hex');

// With a link secret: a short-lived link that signs the agent in directly.
// Without one: the details Moola needs to post the agent's ID to Intelligra's form.
export const buildSignIn = (userId, { baseUrl, accessKey, linkSecret }, nowMs = Date.now()) => {
  if (linkSecret) {
    const exp = Math.floor(nowMs / 1000) + LINK_LIFETIME_SECONDS;
    const sig = sign(userId, exp, linkSecret);
    return { mode: 'signed', userId, url: `${baseUrl}/ddin?user_id=${userId}&exp=${exp}&sig=${sig}` };
  }
  return {
    mode: 'typed',
    userId,
    url: `${baseUrl}/ddin/authenticate?k=${encodeURIComponent(accessKey)}`,
  };
};
