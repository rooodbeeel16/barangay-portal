import { Router, Request, Response } from 'express';
import { db } from '../config/firebase';
import rateLimit from 'express-rate-limit';
import { lastNameMatches } from '../services/publicAccess.service';

const router = Router();

const trackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too many tracking requests. Please slow down.' },
});

router.get('/:trackingId', trackingLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const trackingId = req.params.trackingId.replace(/[^A-Z0-9\-]/gi, '').toUpperCase();

    const snapshot = await db().collection('requests')
      .where('trackingId', '==', trackingId)
      .limit(1)
      .get();

    const data = snapshot.docs[0]?.data();
    // Same answer for an unknown ID and a wrong last name, so IDs cannot be probed
    if (!data || !lastNameMatches(data.lastName, req.query.lastName)) {
      res.status(404).json({ error: 'No request matches that Tracking ID and last name' });
      return;
    }

    res.json({
      trackingId: data.trackingId,
      documentType: data.documentType,
      firstName: data.firstName,
      lastName: data.lastName,
      suffix: data.suffix,
      status: data.status,
      qrCodeDataUrl: data.qrCodeDataUrl,
      statusHistory: (data.statusHistory || []).map((h: any) => ({
        status: h.status,
        timestamp: h.timestamp,
        remarks: h.remarks,
      })),
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      fees: data.fees || [],
      totalFees: data.totalFees || 0,
      isPaid: data.isPaid || false,
    });
  } catch {
    res.status(500).json({ error: 'Failed to track request' });
  }
});

export default router;
