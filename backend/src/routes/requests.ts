import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { db } from '../config/firebase';
import { generateTrackingId } from '../services/trackingId.service';
import { generateQRCodeDataURL } from '../services/qrcode.service';
import { sendRequestSubmittedEmail } from '../services/email.service';
import { DOCUMENT_TYPES, ID_TYPES, displayName } from '../config/constants';
import { uploadIdImage, deleteIdImage, IdImage } from '../services/cloudinary.service';
import multer from 'multer';
import { z } from 'zod';
import * as admin from 'firebase-admin';
import rateLimit from 'express-rate-limit';

const router = Router();

// Stricter rate limit for public submissions. Staff encoding walk-ins are exempt.
const submitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  skip: (_req, res) => res.locals.isStaff === true,
  message: { error: 'Too many requests submitted. Please wait before trying again.' },
});

const baseRequestSchema = z.object({
  documentType: z.enum(['BARANGAY_CLEARANCE', 'CERTIFICATE_OF_RESIDENCY', 'CERTIFICATE_OF_INDIGENCY', 'BUSINESS_PERMIT_ENDORSEMENT', 'INCIDENT_REPORT']),
  firstName: z.string().min(1).max(100),
  middleName: z.string().max(100).optional(),
  lastName: z.string().min(1).max(100),
  suffix: z.string().trim().max(20).optional(),
  birthdate: z.string(),
  age: z.number().int().min(1).max(150),
  gender: z.enum(['Male', 'Female', 'Other']),
  civilStatus: z.enum(['Single', 'Married', 'Widowed', 'Separated']),
  purokSitio: z.string().min(1).max(100),
  streetAddress: z.string().max(200).optional(),
  purpose: z.string().min(5).max(500),
  contactNumber: z.string().max(20).optional().or(z.literal('')),
  email: z.string().optional().refine(val => !val || val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
    message: 'Invalid email address'
  }),
  isWalkIn: z.boolean().default(false),
  idType: z.enum(ID_TYPES).optional(),
  idConsent: z.boolean().optional(),
  idChecked: z.boolean().optional(), // walk-ins: staff saw the physical ID
});

// Online requests arrive as multipart: the form fields as JSON in "data", plus the ID photos.
// 2MB each keeps the whole body under Vercel's 4.5MB limit; the form shrinks photos first.
const idUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 2, fields: 1 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png'].includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG and PNG images are allowed'));
  },
}).fields([{ name: 'idFront', maxCount: 1 }, { name: 'idBack', maxCount: 1 }]);

function readIdUpload(req: Request, res: Response, next: NextFunction): void {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  idUpload(req, res, (err: any) => {
    if (err) {
      res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Each ID photo must be 2MB or smaller' : err.message });
      return;
    }
    try {
      req.body = JSON.parse(req.body.data);
    } catch {
      res.status(400).json({ error: 'Invalid form data' });
      return;
    }
    next();
  });
}

// Submit a new document request
// Walk-ins must come from a signed-in staff member; everything else is public
function identifyWalkIn(req: Request, res: Response, next: NextFunction): void {
  if (req.body?.isWalkIn !== true) {
    next();
    return;
  }
  requireAuth(req, res, () => {
    res.locals.isStaff = true;
    next();
  });
}

router.post('/', readIdUpload, identifyWalkIn, submitLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = baseRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { idType, idConsent, idChecked, ...data } = parsed.data;
    const files = (req.files || {}) as { [field: string]: Express.Multer.File[] };
    const idFront = files.idFront?.[0];
    const idBack = files.idBack?.[0];

    if (data.isWalkIn) {
      if (!idChecked) {
        res.status(400).json({ error: 'Check the resident\'s physical ID before submitting' });
        return;
      }
    } else if (!idType || !idFront) {
      res.status(400).json({ error: 'A valid ID is required. Choose the ID type and attach a photo of its front.' });
      return;
    } else if (!idConsent) {
      res.status(400).json({ error: 'Consent to process your ID is required' });
      return;
    }

    // Check for duplicate pending request (wrapped so missing index won't crash submission)
    try {
      const existingQuery = await db().collection('requests')
        .where('lastName', '==', data.lastName)
        .where('firstName', '==', data.firstName)
        .where('documentType', '==', data.documentType)
        .where('status', 'in', ['PENDING', 'FOR_SIGNATURE', 'READY_FOR_RELEASE'])
        .get();

      const plain = (s?: string) => (s || '').replace(/[.\s]/g, '').toLowerCase();
      const existing = existingQuery.docs.find(d => plain(d.data().suffix) === plain(data.suffix));
      if (existing) {
        res.status(409).json({
          error: 'Duplicate request',
          message: 'There is already a pending request for this document type under this name. Check your email for the Tracking ID, or visit the barangay hall.',
          // Only staff may see the existing ID
          ...(res.locals.isStaff && { trackingId: existing.data().trackingId }),
        });
        return;
      }
    } catch (dupErr: any) {
      // If composite index is missing, log the index creation URL and continue
      console.warn('⚠️ Duplicate check skipped (index may be missing):', dupErr?.message);
      if (dupErr?.message?.includes('index')) {
        console.warn('Create the required index at:', dupErr.message.match(/https:\/\/[^\s]+/)?.[0] || 'Firebase Console');
      }
    }

    const trackingId = await generateTrackingId();
    const qrCodeDataUrl = await generateQRCodeDataURL(trackingId, process.env.FRONTEND_URL || 'http://localhost:3000');

    const idImages: { front?: IdImage; back?: IdImage } = {};
    if (!data.isWalkIn && idFront) {
      try {
        idImages.front = await uploadIdImage(idFront.buffer);
        if (idBack) idImages.back = await uploadIdImage(idBack.buffer);
      } catch (uploadErr) {
        console.error('ID upload failed:', uploadErr);
        await Promise.allSettled(Object.values(idImages).map(deleteIdImage));
        res.status(502).json({ error: 'Your ID photo could not be saved. Please try again.' });
        return;
      }
    }

    const requestData = {
      ...data,
      trackingId,
      qrCodeDataUrl,
      status: 'PENDING',
      statusHistory: [{
        status: 'PENDING',
        timestamp: admin.firestore.Timestamp.now(),
        staffId: data.isWalkIn ? 'system' : 'online',
        staffName: data.isWalkIn ? 'Walk-in (Staff Encoded)' : 'Online Submission',
        remarks: 'Request submitted',
      }],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      uploadedFiles: [],
      isBlacklisted: false,
      ...(data.isWalkIn
        ? { idCheckedAtEntry: true }
        : { idType, idImages, idConsentAt: admin.firestore.Timestamp.now() }),
    };

    let docRef;
    try {
      docRef = await db().collection('requests').add(requestData);
    } catch (saveErr) {
      // Don't leave ID photos behind with no record pointing at them
      await Promise.allSettled(Object.values(idImages).map(deleteIdImage));
      throw saveErr;
    }

    if (data.email) {
      try {
        await sendRequestSubmittedEmail(
          data.email,
          displayName(data),
          trackingId,
          DOCUMENT_TYPES[data.documentType as keyof typeof DOCUMENT_TYPES] || data.documentType,
        );
      } catch (emailErr) {
        console.warn('Email notification failed:', emailErr);
      }
    }

    res.status(201).json({
      success: true,
      trackingId,
      requestId: docRef.id,
      qrCodeDataUrl,
      message: 'Request submitted successfully',
    });
  } catch (err: any) {
    console.error('❌ Error creating request:', err?.message || err);
    if (err?.code) console.error('  Error code:', err.code);
    if (err?.details) console.error('  Details:', err.details);
    res.status(500).json({ error: 'Failed to submit request' });
  }
});

export default router;
