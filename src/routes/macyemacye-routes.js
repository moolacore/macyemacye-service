import express, { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { getMySales, getMySalesSummary, getSignIn, postStep } from '../controllers/macyemacye-controller.js';

const router = Router();

router.use(authenticateToken);
router.get('/sign-in', getSignIn);
router.post('/steps', express.json({ limit: '2kb' }), postStep);
router.get('/sales', getMySales);
router.get('/sales/summary', getMySalesSummary);

export default router;
