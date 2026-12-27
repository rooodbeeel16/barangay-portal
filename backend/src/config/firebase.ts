import * as admin from 'firebase-admin';
import type { Auth } from 'firebase-admin/auth';
import * as fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export function initFirebase(): void {
  if (admin.apps.length > 0) return;

  const serviceAccountPath = path.resolve(__dirname, 'serviceAccount.json');

  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    // Tests: the Auth emulator needs no credentials, and must not use the real project
    admin.initializeApp({
      projectId: process.env.GCLOUD_PROJECT,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    });
  } else if (fs.existsSync(serviceAccountPath)) {
    // Local development: use service account key file
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    });
  } else if (process.env.FIREBASE_PRIVATE_KEY) {
    // Hosts outside Google Cloud (Vercel): the key comes from environment variables
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // Dashboards often store the line breaks as a literal \n
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    });
  } else {
    // Cloud Run / App Hosting: use Application Default Credentials
    admin.initializeApp({
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    });
  }

  console.log('✅ Firebase Admin initialized');
}

export const db = () => admin.firestore();
export const auth = (): Auth => admin.auth();
