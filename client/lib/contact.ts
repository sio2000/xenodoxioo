/** Owner contact details: the only booking channels now (no online booking). */
export const CONTACT_PHONE_DISPLAY = "+30 697 463 7217";
export const CONTACT_PHONE_E164 = "+306974637217";
export const CONTACT_EMAIL = "info@leonidionhouses.com";

export const telHref = `tel:${CONTACT_PHONE_E164}`;

/** mailto link with subject/body prefilled (both URI-encoded). */
export function mailtoHref(subject: string, body = ""): string {
  const params = [`subject=${encodeURIComponent(subject)}`];
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${CONTACT_EMAIL}?${params.join("&")}`;
}
