// Resident document PDFs. The layout mirrors frontend/admin/pdf-preview.html,
// so a change to the preview's text or styling has to be made here too.
import {
  PDFDocument, PDFFont, PDFPage, PDFImage, RGB, rgb, StandardFonts,
  pushGraphicsState, popGraphicsState, moveTo, appendBezierCurve, closePath, clip, endPath, setCharacterSpacing,
} from 'pdf-lib';
import * as fs from 'fs';
import * as path from 'path';
import { BARANGAY } from '../config/constants';

const mm = (v: number) => (v * 72) / 25.4;
const px = (v: number) => v * 0.75; // CSS pixels to points

const PAD_TOP = mm(20);
const PAD_X = mm(20);
const FOOTER_BOTTOM = mm(14);

const hex = (h: string) => rgb(
  parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255,
);
const INK = hex('111111');
const NAVY = hex('1e3a5f');
const GOLD = hex('8c6a12');
const G333 = hex('333333');
const G555 = hex('555555');
const G666 = hex('666666');
const G888 = hex('888888');
const RULE = hex('cccccc');

const TITLES: Record<string, string> = {
  BARANGAY_CLEARANCE: 'Barangay Clearance',
  CERTIFICATE_OF_RESIDENCY: 'Certificate of Residency',
  CERTIFICATE_OF_INDIGENCY: 'Certificate of Indigency',
  BUSINESS_PERMIT_ENDORSEMENT: 'Business Permit Endorsement',
  INCIDENT_REPORT: 'Incident Report',
};

interface Fonts { serif: PDFFont; serifBold: PDFFont; serifItalic: PDFFont; sansBold: PDFFont }

// Text placed by its CSS line box: `top` is measured down from the top of the page
function text(page: PDFPage, value: string, x: number, top: number, lh: number, font: PDFFont, size: number, color: RGB) {
  page.drawText(value, { x, y: page.getHeight() - top - lh / 2 - size * 0.34, font, size, color });
}

function centered(page: PDFPage, value: string, top: number, lh: number, font: PDFFont, size: number, color: RGB, spacing = 0) {
  const width = font.widthOfTextAtSize(value, size) + spacing * (value.length - 1);
  page.pushOperators(setCharacterSpacing(spacing));
  text(page, value, (page.getWidth() - width) / 2, top, lh, font, size, color);
  page.pushOperators(setCharacterSpacing(0));
}

function rule(page: PDFPage, top: number, x1: number, x2: number, thickness: number, color: RGB) {
  const y = page.getHeight() - top - thickness / 2;
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
}

type Run = [string, PDFFont?];
interface Flow { x?: number; width?: number; size?: number; lh?: number; indent?: number; align?: 'justify' | 'center' | 'left'; color?: RGB; font: PDFFont }

// Wraps mixed-font text like an HTML paragraph and returns the new `top`
function paragraph(page: PDFPage, runs: Run[], top: number, o: Flow): number {
  const x = o.x ?? PAD_X;
  const width = o.width ?? page.getWidth() - PAD_X * 2;
  const size = o.size ?? 11;
  const lh = o.lh ?? size * 1.8;
  const align = o.align ?? 'justify';

  // A word can span fonts (a bold name followed by a plain comma)
  const words: { parts: { s: string; font: PDFFont }[]; width: number }[] = [];
  let open = false;
  for (const [value, font = o.font] of runs) {
    for (const piece of value.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) { open = false; continue; }
      if (!open) { words.push({ parts: [], width: 0 }); open = true; }
      const word = words[words.length - 1];
      word.parts.push({ s: piece, font });
      word.width += font.widthOfTextAtSize(piece, size);
    }
  }

  const space = o.font.widthOfTextAtSize(' ', size);
  let i = 0;
  let indent = o.indent ?? 0;
  while (i < words.length) {
    let used = words[i].width;
    let end = i + 1;
    while (end < words.length && used + space + words[end].width <= width - indent) used += space + words[end++].width;

    const gaps = end - i - 1;
    const gap = align === 'justify' && end < words.length && gaps ? space + (width - indent - used) / gaps : space;
    let cx = x + indent + (align === 'center' ? (width - used) / 2 : 0);
    for (; i < end; i++) {
      for (const part of words[i].parts) {
        text(page, part.s, cx, top, lh, part.font, size, o.color ?? INK);
        cx += part.font.widthOfTextAtSize(part.s, size);
      }
      cx += gap;
    }
    top += lh;
    indent = 0;
  }
  return top;
}

async function loadLogo(pdf: PDFDocument, logoUrl?: string): Promise<PDFImage | null> {
  try {
    if (logoUrl?.startsWith('https://')) {
      const res = await fetch(logoUrl);
      if (res.ok) {
        const bytes = Buffer.from(await res.arrayBuffer());
        return bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      }
    }
  } catch { /* fall back to the bundled logo */ }
  try {
    return await pdf.embedPng(fs.readFileSync(path.join(__dirname, '../../../assets/logo/sirangan-bg.png')));
  } catch {
    return null;
  }
}

function circleImage(page: PDFPage, image: PDFImage, x: number, y: number, size: number) {
  const r = size / 2;
  const k = r * 0.5523;
  const cx = x + r;
  const cy = y + r;
  page.pushOperators(
    pushGraphicsState(),
    moveTo(cx + r, cy),
    appendBezierCurve(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    appendBezierCurve(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    appendBezierCurve(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    appendBezierCurve(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    closePath(), clip(), endPath(),
  );
  page.drawImage(image, { x, y, width: size, height: size });
  page.pushOperators(popGraphicsState());
}

const titleCase = (s: string) => s.replace(/\S+/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

function residentName(data: any): string {
  if (data.residentName) return titleCase(data.residentName);
  const raw = `${data.firstName || ''} ${data.middleName ? data.middleName + ' ' : ''}${data.lastName || ''}`.trim();
  return titleCase(raw) + (data.suffix ? ' ' + data.suffix : '');
}

function residentAddress(data: any): string {
  const parts = [data.purokSitio || data.purok, data.streetAddress].filter(Boolean);
  return (parts.length ? parts.join(', ') + ', ' : '') + 'Barangay Sirangan, Sorsogon City, Sorsogon';
}

// "Punong Barangay" block under a signature line
function captainLines(page: PDFPage, f: Fonts, captain: string, x: number, top: number): void {
  text(page, captain.toUpperCase(), x, top, px(25), f.sansBold, px(14), NAVY);
  top += px(25);
  text(page, 'Punong Barangay', x, top, px(22), f.serif, 9, G333);
  text(page, `${BARANGAY.name}, Sorsogon City`, x, top + px(22), px(20), f.serif, 8.5, G888);
}

function signature(page: PDFPage, f: Fonts, captain: string, top: number) {
  text(page, 'Attested by:', PAD_X, top, 18, f.serif, 10, INK);
  top += 18 + px(40);
  rule(page, top, PAD_X, PAD_X + px(200), px(1), INK);
  captainLines(page, f, captain, PAD_X, top + px(5));
}

function incidentReport(page: PDFPage, f: Fonts, data: any, captain: string, top: number) {
  const right = page.getWidth() - PAD_X;
  const section = (label: string, at: number) => {
    text(page, label, PAD_X, at, px(19), f.sansBold, 9.5, NAVY);
    rule(page, at + px(21), PAD_X, right, px(0.5), NAVY);
    return at + px(21.5) + px(6);
  };

  top = section('COMPLAINANT INFORMATION', top);
  const rows: [string, string][] = [
    ['Name:', residentName(data)],
    ['Age:', String(data.age || 'N/A')],
    ['Gender:', data.gender || 'N/A'],
    ['Civil Status:', data.civilStatus || 'N/A'],
    ['Address:', residentAddress(data)],
  ];
  for (const [label, value] of rows) {
    text(page, label, PAD_X, top, 18, f.serifBold, 10, G555);
    const x = PAD_X + px(116);
    top = paragraph(page, [[value]], top, { x, width: right - x, size: 10, lh: 18, align: 'left', font: f.serif }) + px(3);
  }

  top = section('INCIDENT DETAILS', top + px(15));
  text(page, 'Nature / Description of Incident:', PAD_X, top, px(23), f.serifBold, 9.5, G555);
  top = paragraph(page, [[String(data.purpose || '')]], top + px(27), { indent: 27.5, font: f.serif });

  // Two signature columns, each 45% wide
  top += px(36);
  const rightX = PAD_X + (right - PAD_X) * 0.55;
  text(page, 'Prepared by:', PAD_X, top, 17.1, f.serif, 9.5, INK);
  text(page, 'Noted by:', rightX, top, 17.1, f.serif, 9.5, INK);
  top += 17.1 + px(40);
  rule(page, top, PAD_X, PAD_X + px(170), px(1), INK);
  rule(page, top, rightX, rightX + px(170), px(1), INK);
  top += px(5);
  text(page, 'BARANGAY SECRETARY', PAD_X, top, px(22), f.sansBold, 9, NAVY);
  captainLines(page, f, captain, rightX, top);
}

export async function renderDocumentPDF(data: any, config: any, paper: [number, number]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage(paper);
  const f: Fonts = {
    serif: await pdf.embedFont(StandardFonts.TimesRoman),
    serifBold: await pdf.embedFont(StandardFonts.TimesRomanBold),
    serifItalic: await pdf.embedFont(StandardFonts.TimesRomanItalic),
    sansBold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const captain: string = config?.captainName || 'Paquito Eduarte';
  const right = page.getWidth() - PAD_X;

  // Header
  let top = PAD_TOP;
  const logo = await loadLogo(pdf, config?.logoUrl);
  if (logo) {
    circleImage(page, logo, (page.getWidth() - px(64)) / 2, page.getHeight() - top - px(64), px(64));
    top += px(70);
  }
  for (const line of ['Republic of the Philippines', 'Province of Sorsogon', 'Brgy. Sirangan Sorsogon City']) {
    centered(page, line, top, 13.5, f.serif, 9, G555);
    top += 13.5;
  }

  // Title between two gold rules
  top += px(6);
  rule(page, top, PAD_X, right, px(1.5), GOLD);
  top += px(9.5);
  centered(page, (TITLES[data.documentType] || data.documentType).toUpperCase(), top, 21, f.sansBold, 14, NAVY, px(1));
  top += 21 + px(8);
  rule(page, top, PAD_X, right, px(1.5), GOLD);
  top += px(9.5);

  // Issued to / date issued
  const name = residentName(data);
  const date = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
  text(page, 'Issued to: ', PAD_X, top, 13.5, f.serif, 9, G555);
  text(page, name, PAD_X + f.serif.widthOfTextAtSize('Issued to: ', 9), top, 13.5, f.serifBold, 9, G555);
  const dateX = right - f.serifBold.widthOfTextAtSize(date, 9);
  text(page, date, dateX, top, 13.5, f.serifBold, 9, G555);
  text(page, 'Date Issued: ', dateX - f.serif.widthOfTextAtSize('Date Issued: ', 9), top, 13.5, f.serif, 9, G555);
  top += 13.5 + px(14);

  // Body
  const who: Run = [name.toUpperCase(), f.serifBold];
  const purpose: Run = [String(data.purpose || ''), f.serifBold];
  const details = `${data.age || 'N/A'} years old, ${data.civilStatus || 'N/A'}, ${data.gender || 'N/A'}`;
  const address = residentAddress(data);
  const body = (runs: Run[]) => { top = paragraph(page, runs, top, { indent: 27.5, font: f.serif }) + px(10); };
  const closing = (lead: string) => body([[lead], purpose, [' and for whatever legal purpose it may serve.']]);
  const requested = 'This certification is being issued upon the request of the above-named person for the purpose of ';

  if (data.documentType === 'INCIDENT_REPORT') {
    incidentReport(page, f, data, captain, top);
  } else {
    switch (data.documentType) {
      case 'BARANGAY_CLEARANCE':
        body([['This is to certify that '], who, [`, ${details}, a resident of ${address}, is personally known to this office and is a bonafide resident of this barangay.`]]);
        body([['This further certifies that he/she has no derogatory record filed in this office and is a person of good moral character and law-abiding citizen of this community.']]);
        closing(requested);
        top = paragraph(page, [['Valid for six (6) months from date of issue.']], top, { size: 9, color: G666, font: f.serifItalic }) + px(10);
        break;
      case 'CERTIFICATE_OF_RESIDENCY':
        body([['This is to certify that '], who, [`, ${details}, is a bonafide resident of ${address}.`]]);
        body([['This certification is issued to attest to the above-named person\'s residency in this barangay for a period of more than six (6) months.']]);
        closing(requested);
        break;
      case 'CERTIFICATE_OF_INDIGENCY':
        body([['This is to certify that '], who, [`, ${details}, a resident of ${address}, belongs to the indigent sector of our community.`]]);
        body([['This further certifies that the above-named person and his/her family are among the economically disadvantaged members of our community who are dependent on daily wages or minimum income for livelihood.']]);
        closing('This certification is being issued upon his/her request for the purpose of ');
        break;
      case 'BUSINESS_PERMIT_ENDORSEMENT':
        top = paragraph(page, [['TO THE CITY BUSINESS PERMIT AND LICENSING OFFICE']], top, { size: 10, align: 'center', font: f.sansBold }) + px(10);
        top = paragraph(page, [['City of Sorsogon, Sorsogon']], top, { size: 9.5, align: 'center', color: G555, font: f.serif }) + px(16);
        body([['This is to endorse '], who, [`, a bonafide resident of ${address}, who is applying for a business permit/license.`]]);
        body([['This endorsement certifies that the above-named person is known to this office and that the establishment is located within the jurisdiction of Barangay Sirangan, Sorsogon City.']]);
        body([['Purpose: '], purpose]);
        body([['We recommend favorable action on this application.']]);
        break;
      default:
        throw new Error(`Unknown document type: ${data.documentType}`);
    }
    // The signature's 36px top margin overlaps the last paragraph's 10px
    signature(page, f, captain, top + px(26));
  }

  // Footer, anchored to the bottom of the paper
  const note = 'This document is electronically generated by the Barangay Sirangan Digital Portal. For verification, please present this to the Barangay Sirangan Office.';
  const lines = f.serifItalic.widthOfTextAtSize(note, 8) > right - PAD_X ? 2 : 1;
  const footerTop = page.getHeight() - FOOTER_BOTTOM - lines * 12;
  rule(page, footerTop - px(6.5), PAD_X, right, px(0.5), RULE);
  paragraph(page, [[note]], footerTop, { size: 8, lh: 12, align: 'center', color: G888, font: f.serifItalic });

  return Buffer.from(await pdf.save());
}
