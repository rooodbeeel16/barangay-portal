import { Request, Response, NextFunction } from 'express';
import { auth } from '../config/firebase';

export interface AuthRequest extends Request {
  user?: {
    uid: string;
    email: string;
    role: string;
    name: string;
  };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: No token provided' });
    return;
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    // checkRevoked: deactivated and deleted accounts lose access immediately
    const decoded = await auth().verifyIdToken(token, true);
    if (decoded.role !== 'admin' && decoded.role !== 'staff') {
      res.status(403).json({ error: 'Forbidden: This account has no staff role' });
      return;
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      role: decoded.role,
      name: decoded.name || decoded.email || 'Staff',
    };
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  await requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: Admin access required' });
      return;
    }
    next();
  });
}
