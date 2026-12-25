// API docs for the third party: the call this service makes to them for each sale.
// The body is built by buildPayload in notificationService.js.
import { int, money, obj, orNull, ref, str, time } from './helpers.js';

const TAG = 'Third party: sale notifications';

export const thirdPartyTags = [{ name: TAG, description: 'The call we make to your system for each sale. You build this endpoint; we call it' }];

export const thirdPartySchemas = {
  SaleNotificationBody: obj({
    notificationId: int(2, 'The same on every attempt. Use it to ignore a sale you already saved'),
    attempt: int(1, 'Starts at 1. Can go above 5 while a phone is not registered'),
    agent: obj({
      id: orNull(int(4, 'DDIN ID')), name: orNull(str('Test Agent')),
      username: orNull(str('test.agent', 'agent-<DDIN ID> if the agent has never opened Macye Macye')),
    }),
    customer: obj({ firstName: orNull(str('TEST')), lastName: orNull(str('CUSTOMER')), msisdn: orNull(str('250780000001', 'Phone number')) }),
    sale: obj({
      id: int(1), onboardDate: orNull(time('Sale time, in UTC')), deviceName: orNull(str('Rimo Plus')), imei: orNull(str('860000000000001')),
      loanTitle: orNull(str('ISL5-9Months')), downPayment: orNull(money(24900)), loanAmount: orNull(money(303750)),
      storeName: orNull(str('Test Store')), storeAddress: orNull(str('Kigali')), repName: orNull(str('Test Agent')),
    }),
  }),
};

// Not an endpoint of this service, so it has its own server.
export const THIRD_PARTY_PATH = '/your-callback-url';

export const thirdPartyPaths = {
  [THIRD_PARTY_PATH]: {
    servers: [{ url: 'https://your-system.example', description: 'Your system. An example address: Execute does not work here' }],
    post: {
      tags: [TAG],
      summary: 'We call this URL on your system, once per sale',
      description: [
        '**What you give us**',
        '',
        '1. An HTTPS URL that accepts `POST` with a JSON body: a test URL and a live one, if you have both. Give the final URL, because we do not follow redirects.',
        '2. A secret. We never send it; we sign each call with it. `X-Phone-Timestamp` is the time in seconds, and `X-Phone-Signature` is `sha256=` plus the hex HMAC-SHA256 of `<timestamp>.<raw body>`. Share it through a secure channel, not by email or chat.',
        '3. Whether you accept calls only from known IP addresses, so we can send you ours.',
        '',
        '**How to answer**',
        '',
        '- **Received:** any 2xx status, within 10 seconds. We do not read the response body.',
        '- **Not received:** any other status, or no answer. We try again after a later sales sync (every 5 minutes by default), up to 5 attempts in total.',
        '- **Phone not registered yet:** answer 404 with `{"status":"REJECTED","error":"No registered phone matches sale.imei."}`. We then try again every hour, for 7 days.',
        '- **Repeats:** the same sale can arrive more than once. Ignore a `notificationId` you have already saved.',
        '',
        "Amounts are in RWF. The customer's national ID is never sent.",
      ].join('\n'),
      security: [{ ThirdPartyKey: [] }],
      requestBody: { required: true, content: { 'application/json': { schema: ref('SaleNotificationBody') } } },
      responses: {
        '2XX': { description: 'Received. We do not send this sale again' },
        default: { description: 'Not received. We try again, up to 5 attempts, or every hour for 7 days if the phone is not registered yet' },
      },
    },
  },
};
