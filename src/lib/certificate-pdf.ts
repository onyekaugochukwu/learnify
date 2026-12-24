import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { env } from "./env";
import { fmtDate } from "./format";
import { readObject } from "./storage";

type CertData = {
  code: string;
  learnerName: string;
  courseTitle: string;
  schoolName: string;
  instructorName: string | null;
  issuedAt: Date;
  accentColor: string;
  signatureKey: string | null;
};

function hexToRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x0e6b5c;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** A4 landscape certificate, with the instructor's uploaded signature when present. */
export async function renderCertificatePdf(c: CertData) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificate – ${c.courseTitle}`);
  pdf.setAuthor(c.schoolName);
  const page = pdf.addPage([841.89, 595.28]);
  const { width, height } = page.getSize();
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(c.accentColor);
  const ink = rgb(0.086, 0.094, 0.114);
  const muted = rgb(0.35, 0.36, 0.4);

  page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 0.992, 0.973) });
  page.drawRectangle({ x: 28, y: 28, width: width - 56, height: height - 56, borderColor: accent, borderWidth: 2.5 });
  page.drawRectangle({ x: 36, y: 36, width: width - 72, height: height - 72, borderColor: accent, borderWidth: 0.8 });

  const center = (text: string, y: number, font = sans, size = 12, color = muted) => {
    let s = size;
    while (font.widthOfTextAtSize(text, s) > width - 140 && s > 10) s -= 1;
    page.drawText(text, { x: (width - font.widthOfTextAtSize(text, s)) / 2, y, size: s, font, color });
  };

  center("CERTIFICATE OF COMPLETION", height - 120, sansBold, 12, muted);
  center("This certifies that", height - 165, sans, 13);
  center(c.learnerName, height - 225, serifBold, 46, ink);
  center("has completed", height - 262, sans, 13);
  center(c.courseTitle, height - 305, serif, 28, ink);
  center(`offered by ${c.schoolName}`, height - 335, sans, 13);

  const lineY = 150;
  const colW = 200;
  const leftX = width / 2 - colW - 40;
  const rightX = width / 2 + 40;

  if (c.signatureKey) {
    const bytes = await readObject(c.signatureKey);
    if (bytes) {
      try {
        const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
        const img = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        const scale = Math.min(colW / img.width, 55 / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        page.drawImage(img, { x: leftX + (colW - w) / 2, y: lineY + 4, width: w, height: h });
      } catch (err) {
        console.error("[certificate] could not embed signature", err);
      }
    }
  }

  for (const [x, top, bottom] of [
    [leftX, c.instructorName ?? c.schoolName, c.instructorName ? "Instructor" : "Issued by"],
    [rightX, fmtDate(c.issuedAt, "long"), "Date issued"],
  ] as const) {
    page.drawLine({ start: { x, y: lineY }, end: { x: x + colW, y: lineY }, thickness: 0.8, color: ink });
    page.drawText(top, { x: x + (colW - sansBold.widthOfTextAtSize(top, 12)) / 2, y: lineY - 18, size: 12, font: sansBold, color: ink });
    page.drawText(bottom, { x: x + (colW - sans.widthOfTextAtSize(bottom, 10)) / 2, y: lineY - 33, size: 10, font: sans, color: muted });
  }

  center(`Certificate ID ${c.code}  ·  Verify at ${env.appUrl}/certificates/${c.code}`, 64, sans, 9);
  return pdf.save();
}
