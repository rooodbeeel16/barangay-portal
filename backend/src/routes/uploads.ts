import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { auth } from '../config/firebase';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { uploadImage } from '../services/cloudinary.service';

const router = Router();

const MAX_MB = 2;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.jpg', '.jpeg', '.png'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG and PNG images are allowed'));
    }
  },
});

// POST /uploads/official-image — admin only, permanent URL for official photos
router.post('/official-image', requireAdmin, upload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }
    const { filename, url } = await uploadImage(req.file.buffer, 'officials');
    res.json({ success: true, url, filename });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

// POST /uploads/profile-image — authenticated user, permanent URL, updates Firebase Auth photoURL
router.post('/profile-image', requireAuth, upload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }
    // One image per account: a new photo replaces the old one
    const { filename, url } = await uploadImage(req.file.buffer, 'profiles', req.user!.uid);
    await auth().updateUser(req.user!.uid, { photoURL: url });
    res.json({ success: true, url, filename });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

// Rejected files (too large, wrong type) reach the browser as JSON, not an HTML error page
router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const tooLarge = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
  res.status(400).json({ error: tooLarge ? `Image must be ${MAX_MB}MB or smaller` : err.message });
});

export default router;
