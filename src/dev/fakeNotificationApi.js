// A stand-in for the third-party API, for testing only: npm run fake-api
// It listens on this computer only and keeps what it receives in memory until it stops.
//   POST /sales            receives one sale
//   POST /sales?fail=500   answers with that error instead
//   GET  /sales            shows everything received
import express from 'express';

const port = Number(process.env.FAKE_API_PORT) || 7099;
const received = new Map();
const app = express();

app.post('/sales', express.json(), (req, res) => {
  const fail = Number(req.query.fail);
  if (fail >= 400 && fail <= 599) return res.status(fail).json({ success: false, message: 'Fake failure' });
  const id = req.body?.notificationId;
  if (!id || !req.body.sale) return res.status(400).json({ success: false, message: 'notificationId and sale are required' });
  const repeated = received.has(id);
  received.set(id, { receivedAt: new Date().toISOString(), ...req.body });
  console.log(`${repeated ? 'Received again' : 'Received'}: notification ${id}, sale ${req.body.sale.id}, agent ${req.body.agent?.id}`);
  res.status(repeated ? 200 : 201).json({ success: true, repeated });
});
app.get('/sales', (_req, res) => res.json({ total: received.size, sales: [...received.values()] }));

app.listen(port, '127.0.0.1', (error) => {
  if (error) throw error;
  console.log(`Fake third-party API: http://127.0.0.1:${port}/sales`);
});
