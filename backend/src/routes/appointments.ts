import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { createAppointment, getAppointmentsByDate } from '../services/appointment.service';
import { db } from '../config/firebase';
import {
  sendAppointmentRequestEmail,
  sendAppointmentStatusEmail,
  sendPickupAppointmentEmail,
} from '../services/email.service';
import * as admin from 'firebase-admin';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { DOCUMENT_TYPES } from '../config/constants';
import { lastNameMatches } from '../services/publicAccess.service';

const router = Router();

// ─── General Appointment Requests (walk-in scheduling, public) ───────────────

const generalRequestSchema = z.object({
  name:    z.string().min(1).max(200),
  contact: z.string().min(1).max(50),
  email:   z.string().email().max(200),
  purpose: z.string().min(1).max(300),
  date:    z.string().min(1),
  time:    z.string().min(1),
});

// Public and sends email to the address given, so it is limited
const generalLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: { error: 'Too many appointment requests. Please try again later.' },
});

// Create general appointment request (public)
router.post('/general', generalLimiter, async (req, res: Response): Promise<void> => {
  const parsed = generalRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
    return;
  }
  try {
    const ref = await db().collection('appointmentRequests').add({
      ...parsed.data,
      status: 'PENDING',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    try {
      await sendAppointmentRequestEmail(
        parsed.data.email,
        parsed.data.name,
        parsed.data.purpose,
        parsed.data.date,
        parsed.data.time,
      );
    } catch (emailErr) {
      console.warn('Email notification failed:', emailErr);
    }

    res.status(201).json({ success: true, id: ref.id });
  } catch {
    res.status(500).json({ error: 'Failed to create appointment request' });
  }
});

// Get all general appointment requests (admin)
router.get('/general', requireAuth, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const snapshot = await db().collection('appointmentRequests')
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();
    res.json({ appointments: snapshot.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'Failed to fetch appointment requests' });
  }
});

// Get all archived general appointment requests (admin)
// Must be defined BEFORE /general/:id routes so "archive" is not captured as :id
router.get('/general/archive', requireAuth, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const snapshot = await db().collection('appointmentRequestsArchive')
      .orderBy('archivedAt', 'desc')
      .limit(500)
      .get();
    res.json({ appointments: snapshot.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'Failed to fetch archived appointments' });
  }
});

// Purge expired archived records (>3 months old) — must be before /general/:id/archive
router.post('/general/archive/purge-expired', requireAuth, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const now = new Date().toISOString();
    const snapshot = await db().collection('appointmentRequestsArchive')
      .where('deleteAfter', '<=', now)
      .get();
    const batch = db().batch();
    snapshot.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    res.json({ success: true, purged: snapshot.size });
  } catch {
    res.status(500).json({ error: 'Failed to purge expired records' });
  }
});

// Permanent-delete an archived record — must be before DELETE /general/:id
router.delete('/general/archive/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await db().collection('appointmentRequestsArchive').doc(req.params.id).delete();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete archived record' });
  }
});

// Admin action: approve / decline / reschedule
router.patch('/general/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  const schema = z.object({
    action:  z.enum(['APPROVE', 'DECLINE', 'RESCHEDULE']),
    reason:  z.string().max(500).optional(),
    newDate: z.string().optional(),
    newTime: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
    return;
  }
  const { action, reason, newDate, newTime } = parsed.data;
  const update: Record<string, unknown> = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (action === 'APPROVE') {
    update.status = 'APPROVED';
  } else if (action === 'DECLINE') {
    update.status = 'DECLINED';
    if (reason) update.declineReason = reason;
  } else {
    if (!newDate || !newTime) {
      res.status(400).json({ error: 'newDate and newTime are required for reschedule' });
      return;
    }
    update.status = 'RESCHEDULED';
    update.date = newDate;
    update.time = newTime;
    if (reason) update.rescheduleNote = reason;
  }
  try {
    await db().collection('appointmentRequests').doc(req.params.id).update(update);

    try {
      const snap = await db().collection('appointmentRequests').doc(req.params.id).get();
      const apptData = snap.data();
      if (apptData?.email) {
        await sendAppointmentStatusEmail(
          apptData.email,
          apptData.name,
          apptData.purpose,
          action,
          action === 'RESCHEDULE' ? newDate : undefined,
          action === 'RESCHEDULE' ? newTime : undefined,
          reason,
        );
      }
    } catch (emailErr) {
      console.warn('Email notification failed:', emailErr);
    }

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to update appointment request' });
  }
});

// Archive a general appointment request — moves to archive collection (admin)
router.post('/general/:id/archive', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const docRef = db().collection('appointmentRequests').doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) { res.status(404).json({ error: 'Not found' }); return; }
    await db().collection('appointmentRequestsArchive').doc(req.params.id).set({
      ...snap.data(),
      archivedAt: admin.firestore.FieldValue.serverTimestamp(),
      deleteAfter: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await docRef.delete();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to archive appointment request' });
  }
});

// Permanent-delete a general appointment request (admin)
router.delete('/general/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await db().collection('appointmentRequests').doc(req.params.id).delete();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete appointment request' });
  }
});

// ─── Document-Pickup Appointments ────────────────────────────────────────────

const bookingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'Too many booking attempts. Please try again later.' },
});

// Create appointment (public — the resident proves ownership with tracking ID + last name)
router.post('/', bookingLimiter, async (req, res: Response): Promise<void> => {
  try {
    const schema = z.object({
      trackingId: z.string().min(1).max(50),
      lastName: z.string().min(1).max(100),
      appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      appointmentTime: z.string().min(1).max(20),
      notes: z.string().max(500).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    const { lastName, ...booking } = parsed.data;

    const snapshot = await db().collection('requests')
      .where('trackingId', '==', booking.trackingId.toUpperCase())
      .limit(1)
      .get();
    const doc = snapshot.docs[0];
    const request = doc?.data();
    if (!request || !lastNameMatches(request.lastName, lastName)) {
      res.status(404).json({ error: 'No request matches that Tracking ID and last name' });
      return;
    }
    if (request.status !== 'READY_FOR_RELEASE') {
      res.status(400).json({ error: 'Appointments can only be booked when document is Ready for Release' });
      return;
    }

    // Name and document type come from the record, never from the caller
    const appointment = {
      ...booking,
      requestId: doc.id,
      trackingId: request.trackingId,
      residentName: `${request.firstName} ${request.lastName}`,
      documentType: request.documentType,
    };
    const id = await createAppointment(appointment);

    try {
      if (request.email) {
        await sendPickupAppointmentEmail(
          request.email,
          appointment.residentName,
          DOCUMENT_TYPES[request.documentType as keyof typeof DOCUMENT_TYPES] || request.documentType,
          appointment.trackingId,
          appointment.appointmentDate,
          appointment.appointmentTime,
        );
      }
    } catch (emailErr) {
      console.warn('Email notification failed:', emailErr);
    }

    res.status(201).json({ success: true, appointmentId: id });
  } catch (err) {
    console.error('Error creating appointment:', err);
    res.status(500).json({ error: 'Failed to create appointment' });
  }
});

// Get appointments by date (admin)
router.get('/by-date/:date', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const appointments = await getAppointmentsByDate(req.params.date);
    res.json({ appointments });
  } catch {
    res.status(500).json({ error: 'Failed to fetch appointments' });
  }
});

// Get all appointments (admin)
router.get('/', requireAuth, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const snapshot = await db().collection('appointments')
      .orderBy('appointmentDate', 'desc')
      .limit(100)
      .get();
    res.json({ appointments: snapshot.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'Failed to fetch appointments' });
  }
});

// Update appointment status (admin)
router.patch('/:id', requireAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const parsed = z.object({ status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }
    const { status } = parsed.data;
    await db().collection('appointments').doc(req.params.id).update({
      status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to update appointment' });
  }
});

export default router;
