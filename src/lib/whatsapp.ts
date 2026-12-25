/** WhatsApp click-to-chat links. Pure, so it can be unit-tested. */

/** Digits only, with the country code; a leading 0 (local format) isn't accepted, as wa.me needs the full number. */
export function cleanWhatsapp(input: string | null | undefined): string | null {
  const digits = String(input ?? "").replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return digits;
}

export function whatsappLink(number: string | null | undefined, text: string): string | null {
  const n = cleanWhatsapp(number);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
