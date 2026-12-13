import crypto from 'crypto';

// "2026-12-03 10:15:30.250 +0200" -> Date
export const parseOnboardDate = (value) => {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?) ([+-]\d{2}):?(\d{2})$/.exec(value || '');
  if (!m) return null;
  const date = new Date(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const mapSale = (s, isMock) => ({
  // Intelligra sends no sale ID, so identify a sale by customer + phone + time.
  saleKey: crypto.createHash('sha256').update([s.msisdn, s.imei, s.onboard_date].join('|')).digest('hex'),
  isMock,
  agentId: s.DDIN_user_id ?? null,
  msisdn: s.msisdn,
  firstName: s.firstname,
  lastName: s.lastname,
  nationalId: s.bvn,
  onboardDate: parseOnboardDate(s.onboard_date),
  downPayment: s.downpayment,
  loanTitle: s.loan_title,
  loanAmount: s.loan_amount,
  deviceName: s.device_name,
  imei: s.imei,
  storeName: s.store_name,
  storeAddress: s.store_address,
  repName: s.rep_name,
});
