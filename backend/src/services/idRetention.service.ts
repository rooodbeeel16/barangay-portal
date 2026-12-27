import * as admin from 'firebase-admin';
import { db } from '../config/firebase';
import { ID_RETENTION_DAYS } from '../config/constants';
import { deleteIdImage } from './cloudinary.service';

/** Fields to merge into a status update so the ID image expires on schedule. */
export function idExpiryFor(status: string): { idPurgeAt?: admin.firestore.Timestamp } {
  const days = ID_RETENTION_DAYS[status];
  if (!days) return {};
  return { idPurgeAt: admin.firestore.Timestamp.fromMillis(Date.now() + days * 24 * 60 * 60 * 1000) };
}

/** Delete ID images past their date. The ID type and verification record stay. */
export async function purgeExpiredIds(): Promise<number> {
  const snapshot = await db().collection('requests')
    .where('idPurgeAt', '<=', admin.firestore.Timestamp.now())
    .limit(20)
    .get();

  let purged = 0;
  for (const doc of snapshot.docs) {
    const images = Object.values(doc.data().idImages || {}) as { publicId: string; format: string }[];
    try {
      await Promise.all(images.map(deleteIdImage));
      await doc.ref.update({
        idImages: admin.firestore.FieldValue.delete(),
        idPurgeAt: admin.firestore.FieldValue.delete(),
        ...(images.length && { idPurgedAt: admin.firestore.FieldValue.serverTimestamp() }),
      });
      purged++;
    } catch (err) {
      console.warn(`ID purge failed for ${doc.id}; will retry:`, err);
    }
  }
  return purged;
}

let lastRun = 0;

/**
 * Run the purge at most once an hour, triggered by staff using the portal, so
 * neither host needs a scheduler. A failure never blocks the page.
 */
export async function purgeExpiredIdsIfDue(): Promise<void> {
  if (Date.now() - lastRun < 60 * 60 * 1000) return;
  lastRun = Date.now();
  try {
    await purgeExpiredIds();
  } catch (err) {
    console.warn('ID purge failed:', err);
  }
}
