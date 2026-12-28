import * as admin from 'firebase-admin';
import { db } from '../config/firebase';
import { RETENTION_DAYS } from '../config/constants';
import { deleteIdImage } from './cloudinary.service';

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 400; // Firestore allows 500 writes per batch

const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

/** Fields that archive a request and date its permanent deletion. */
export function archiveFields() {
  return {
    archivedAt: admin.firestore.Timestamp.now(),
    deleteAfter: admin.firestore.Timestamp.fromMillis(Date.now() + RETENTION_DAYS.archivedRequest * DAY),
  };
}

/** Archive requests that have been Released or Rejected for long enough. */
async function archiveClosedRequests(): Promise<void> {
  const cutoff = daysAgo(RETENTION_DAYS.closedRequest).getTime();
  const snapshot = await db().collection('requests').where('status', 'in', ['RELEASED', 'REJECTED']).get();
  const due = snapshot.docs.filter(doc => {
    const { archivedAt, updatedAt, createdAt, restoredAt } = doc.data();
    const lastTouched = Math.max((updatedAt || createdAt)?.toMillis() ?? Date.now(), restoredAt?.toMillis() ?? 0);
    return !archivedAt && lastTouched <= cutoff;
  }).slice(0, BATCH);
  if (!due.length) return;

  const batch = db().batch();
  due.forEach(doc => batch.update(doc.ref, archiveFields()));
  await batch.commit();
}

/** Permanently delete expired archived requests and any ID photos still attached. */
async function deleteExpiredRequests(): Promise<void> {
  const snapshot = await db().collection('requests')
    .where('deleteAfter', '<=', admin.firestore.Timestamp.now())
    .limit(50)
    .get();

  for (const doc of snapshot.docs) {
    // Blacklisted residents stay on record
    if (doc.data().isBlacklisted) continue;
    try {
      const images = Object.values(doc.data().idImages || {}) as { publicId: string; format: string }[];
      await Promise.all(images.map(deleteIdImage));
      await doc.ref.delete();
    } catch (err) {
      console.warn(`Delete failed for request ${doc.id}; will retry:`, err);
    }
  }
}

async function deleteWhereOlder(collection: string, field: string, cutoff: unknown): Promise<void> {
  const snapshot = await db().collection(collection).where(field, '<=', cutoff).limit(BATCH).get();
  if (snapshot.empty) return;
  const batch = db().batch();
  snapshot.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
}

export async function runRetention(): Promise<void> {
  const jobs = await Promise.allSettled([
    archiveClosedRequests(),
    deleteExpiredRequests(),
    // Archived appointment requests carry their own date, stored as ISO text
    deleteWhereOlder('appointmentRequestsArchive', 'deleteAfter', new Date().toISOString()),
    deleteWhereOlder('appointments', 'appointmentDate',
      daysAgo(RETENTION_DAYS.pickupAppointment).toISOString().slice(0, 10)),
    deleteWhereOlder('audit_logs', 'timestamp', daysAgo(RETENTION_DAYS.auditLog)),
  ]);
  jobs.forEach(job => { if (job.status === 'rejected') console.warn('Retention job failed:', job.reason); });
}

let lastRun = 0;

/**
 * Run at most once a day, triggered by staff using the portal, so neither host
 * needs a scheduler. A failure never blocks the page.
 */
export async function runRetentionIfDue(): Promise<void> {
  if (Date.now() - lastRun < DAY) return;
  lastRun = Date.now();
  await runRetention();
}
