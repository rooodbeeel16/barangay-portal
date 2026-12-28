import { randomInt } from 'crypto';
import { db } from '../config/firebase';
import { BARANGAY } from '../config/constants';

// No 0/O or 1/I/L, so a printed ID cannot be misread when typed back in
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;

/** Random rather than counted up, so one resident's ID does not reveal the next. */
export async function generateTrackingId(): Promise<string> {
  const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const trackingId = `BRGY-${BARANGAY.code}-${new Date().getFullYear()}-${code}`;
  // create() fails if the ID was ever handed out, so two requests can never share one
  await db().collection('_trackingIds').doc(trackingId).create({ createdAt: new Date() });
  return trackingId;
}
