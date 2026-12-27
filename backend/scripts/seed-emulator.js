/**
 * Seed the Firestore emulator with sample data for local development.
 * Run AFTER starting the emulator: npx firebase-tools emulators:start --only firestore
 *
 * Usage (from /backend):
 *   node scripts/seed-emulator.js
 */

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';

const admin = require('firebase-admin');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'barangay-portal-15469' });
}

const db = admin.firestore();

const now = admin.firestore.Timestamp.now();
const yesterday = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000));
const twoDaysAgo = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 172800000));

const REQUESTS = [
  {
    trackingId: 'SIR-2026-001',
    firstName: 'Maria', lastName: 'Santos', middleName: 'Cruz',
    birthdate: '1990-05-12', address: 'Purok 1, Brgy. Sirangan',
    contactNumber: '09171234567', email: 'maria.santos@email.com',
    documentType: 'BARANGAY_CLEARANCE', purpose: 'Employment',
    status: 'PENDING', createdAt: twoDaysAgo, updatedAt: twoDaysAgo,
  },
  {
    trackingId: 'SIR-2026-002',
    firstName: 'Juan', lastName: 'Dela Cruz', middleName: 'Reyes',
    birthdate: '1985-11-23', address: 'Purok 2, Brgy. Sirangan',
    contactNumber: '09281234567', email: 'juan.dc@email.com',
    documentType: 'CERTIFICATE_OF_RESIDENCY', purpose: 'Bank Requirement',
    status: 'FOR_SIGNATURE', createdAt: yesterday, updatedAt: yesterday,
  },
  {
    trackingId: 'SIR-2026-003',
    firstName: 'Ana', lastName: 'Reyes', middleName: 'Bautista',
    birthdate: '2000-03-08', address: 'Purok 3, Brgy. Sirangan',
    contactNumber: '09391234567', email: 'ana.reyes@email.com',
    documentType: 'CERTIFICATE_OF_INDIGENCY', purpose: 'Scholarship',
    status: 'READY_FOR_RELEASE', createdAt: yesterday, updatedAt: now,
  },
  {
    trackingId: 'SIR-2026-004',
    firstName: 'Pedro', lastName: 'Garcia', middleName: 'Lim',
    birthdate: '1978-07-30', address: 'Purok 4, Brgy. Sirangan',
    contactNumber: '09501234567', email: 'pedro.garcia@email.com',
    documentType: 'BUSINESS_PERMIT_ENDORSEMENT', purpose: 'Business Registration',
    status: 'RELEASED', createdAt: twoDaysAgo, updatedAt: now,
  },
  {
    trackingId: 'SIR-2026-005',
    firstName: 'Rosa', lastName: 'Mendoza', middleName: 'Villanueva',
    birthdate: '1995-09-15', address: 'Purok 1, Brgy. Sirangan',
    contactNumber: '09611234567', email: 'rosa.m@email.com',
    documentType: 'BARANGAY_CLEARANCE', purpose: 'Travel Abroad',
    status: 'PENDING', createdAt: now, updatedAt: now,
  },
  {
    trackingId: 'SIR-2026-006',
    firstName: 'Carlos', lastName: 'Fernandez', middleName: 'Tan',
    birthdate: '1970-01-20', address: 'Purok 5, Brgy. Sirangan',
    contactNumber: '09721234567', email: 'carlos.f@email.com',
    documentType: 'INCIDENT_REPORT', purpose: 'Police Blotter Reference',
    status: 'RELEASED', createdAt: twoDaysAgo, updatedAt: yesterday,
  },
];

const ANNOUNCEMENTS = [
  {
    title: 'Barangay Assembly Meeting',
    content: 'There will be a barangay assembly meeting on May 20, 2026 at 8:00 AM at the Barangay Hall. All residents are encouraged to attend.',
    category: 'EVENT',
    status: 'PUBLISHED',
    imageUrl: '',
    createdAt: yesterday,
    updatedAt: yesterday,
  },
  {
    title: 'Holiday Notice: Regular Office Hours',
    content: 'The barangay hall will be closed on May 20, 2026 in observance of the national holiday. We will resume normal operations on May 21.',
    category: 'NOTICE',
    status: 'PUBLISHED',
    imageUrl: '',
    createdAt: now,
    updatedAt: now,
  },
];

const BLOTTER = [
  {
    caseNumber: 'BLT-2026-001',
    complainant: 'Jose Reyes',
    respondent: 'Unknown Party',
    incident: 'Noise Complaint',
    description: 'Loud music past midnight disturbing neighbors.',
    status: 'OPEN',
    createdAt: yesterday,
    updatedAt: yesterday,
  },
  {
    caseNumber: 'BLT-2026-002',
    complainant: 'Lilia Santos',
    respondent: 'Marco Cruz',
    incident: 'Property Dispute',
    description: 'Boundary dispute between neighboring properties.',
    status: 'UNDER_MEDIATION',
    createdAt: twoDaysAgo,
    updatedAt: now,
  },
];

async function seed() {
  console.log('🌱 Seeding Firestore emulator...\n');

  // Requests
  console.log('📋 Adding requests...');
  const reqBatch = db.batch();
  for (const r of REQUESTS) {
    reqBatch.set(db.collection('requests').doc(), r);
  }
  await reqBatch.commit();
  console.log(`   ✅ ${REQUESTS.length} requests added`);

  // Announcements
  console.log('📢 Adding announcements...');
  const annBatch = db.batch();
  for (const a of ANNOUNCEMENTS) {
    annBatch.set(db.collection('announcements').doc(), a);
  }
  await annBatch.commit();
  console.log(`   ✅ ${ANNOUNCEMENTS.length} announcements added`);

  // Blotter
  console.log('📁 Adding blotter entries...');
  const blotBatch = db.batch();
  for (const b of BLOTTER) {
    blotBatch.set(db.collection('blotter').doc(), b);
  }
  await blotBatch.commit();
  console.log(`   ✅ ${BLOTTER.length} blotter entries added`);

  // Config
  console.log('⚙️  Adding barangay config...');
  await db.collection('config').doc('barangay').set({
    name: 'Barangay Sirangan',
    municipality: 'Sorsogon City',
    province: 'Sorsogon',
    address: 'Barangay Sirangan, Sorsogon City, Sorsogon',
    phone: '0993-054-8154',
    email: 'barangaysirangan@gmail.com',
    officeHours: 'Monday - Friday, 8:00 AM - 5:00 PM',
    logoUrl: '',
    captainName: 'Hon. Sample Captain',
    captainSignatureUrl: '',
    holidays: [],
    closureDates: [],
  });
  console.log('   ✅ Config added');

  console.log('\n✅ Seed complete! Emulator data is ready at http://127.0.0.1:4000/firestore');
  process.exit(0);
}

seed().catch(e => {
  console.error('❌ Seed failed:', e.message);
  process.exit(1);
});
