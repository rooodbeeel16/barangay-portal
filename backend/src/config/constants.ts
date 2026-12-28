export const BARANGAY = {
  name: 'Barangay Sirangan',
  municipality: 'Sorsogon City',
  province: 'Sorsogon',
  code: 'SIR',
  address: 'Barangay Sirangan, Sorsogon City, Sorsogon',
  phone: '0993-054-8154',
  email: 'barangaysirangan@gmail.com',
};

export const DOCUMENT_TYPES = {
  BARANGAY_CLEARANCE: 'Barangay Clearance',
  CERTIFICATE_OF_RESIDENCY: 'Certificate of Residency',
  CERTIFICATE_OF_INDIGENCY: 'Certificate of Indigency',
  BUSINESS_PERMIT_ENDORSEMENT: 'Business Permit Endorsement',
  INCIDENT_REPORT: 'Incident Report',
} as const;

export type DocumentType = keyof typeof DOCUMENT_TYPES;

export const REQUEST_STATUS = {
  PENDING: 'Pending',
  FOR_SIGNATURE: 'For Signature',
  READY_FOR_RELEASE: 'Ready for Release',
  RELEASED: 'Released',
  REJECTED: 'Rejected',
} as const;

export type RequestStatus = keyof typeof REQUEST_STATUS;

export const STATUS_FLOW: Record<string, string[]> = {
  PENDING: ['FOR_SIGNATURE', 'READY_FOR_RELEASE', 'REJECTED'],
  FOR_SIGNATURE: ['READY_FOR_RELEASE', 'REJECTED'],
  READY_FOR_RELEASE: ['RELEASED', 'REJECTED'],
  RELEASED: [],
  REJECTED: [],
};

export const ID_TYPES = [
  'National ID (PhilSys)',
  "Driver's License",
  'Passport',
  'UMID',
  'PhilHealth ID',
  'Postal ID',
  "Voter's ID",
  'Senior Citizen ID',
  'PWD ID',
  'School ID',
  'Other government ID',
] as const;

// Days an uploaded ID image is kept after the request reaches each status
export const ID_RETENTION_DAYS: Record<string, number> = {
  READY_FOR_RELEASE: 90, // never collected
  RELEASED: 30,
  REJECTED: 30,
};

// Days before old records are archived or permanently deleted
export const RETENTION_DAYS = {
  closedRequest: 30,       // Released or Rejected, then archived
  archivedRequest: 365,    // archived, then deleted
  pickupAppointment: 365,  // after the appointment date, then deleted
  auditLog: 730,
};

export const PICKUP_NOTE =
  'Bring the same valid ID you uploaded and your Tracking ID. If someone else will pick up, they need your authorization letter, their own ID and a copy of yours.';

export const ROLES = {
  ADMIN: 'admin',
  STAFF: 'staff',
} as const;

// ─── BLOTTER MANAGEMENT ──────────────────────────────────────────────────────

export const BLOTTER_STATUS = {
  OPEN: 'Open',
  UNDER_MEDIATION: 'Under Mediation',
  SETTLED: 'Settled',
  ESCALATED: 'Escalated to Higher Authority',
  ESCALATED_RETURNED: 'Escalated (Returned to Barangay)',
  DISMISSED: 'Dismissed',
} as const;

export type BlotterStatus = keyof typeof BLOTTER_STATUS;

export const BLOTTER_STATUS_FLOW: Record<string, string[]> = {
  OPEN: ['UNDER_MEDIATION', 'DISMISSED'],
  UNDER_MEDIATION: ['SETTLED', 'ESCALATED', 'OPEN'],
  SETTLED: [],
  ESCALATED: ['ESCALATED_RETURNED'],
  ESCALATED_RETURNED: ['UNDER_MEDIATION', 'DISMISSED'],
  DISMISSED: [],
};

export const NATURE_OF_COMPLAINTS = [
  'Noise Complaint',
  'Physical Altercation',
  'Property Dispute',
  'Domestic Dispute',
  'Verbal Abuse / Harassment',
  'Trespassing',
  'Theft / Robbery',
  'Vandalism',
  'Animal Nuisance',
  'Business Dispute',
  'Neighborhood Dispute',
  'Threats / Intimidation',
  'Others',
] as const;

export type NatureOfComplaint = typeof NATURE_OF_COMPLAINTS[number];

/** A resident's name as shown to people, e.g. "Juan Dela Cruz Jr." */
export function displayName(p: { firstName?: string; lastName?: string; suffix?: string }): string {
  return [p.firstName, p.lastName, p.suffix].filter(Boolean).join(' ');
}
