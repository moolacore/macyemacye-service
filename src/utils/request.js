export const toInt = (value, fallback, max) => {
  const n = Number.parseInt(value, 10);
  return n > 0 ? Math.min(n, max) : fallback;
};

export const cleanText = (value, max = 100) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Admin and finance may pull large pages for CSV export; viewers may not.
export const maxPageSize = (role) => (role === 'viewer' ? 100 : 5000);
