import "server-only";
import type { Citation } from "@/db/schema";
import { fileUrl } from "../storage";
import { schoolPath } from "../paths";
import { formatTimestamp } from "../kb/text";
import { markCitations, renderRich } from "./render";

/** What the browser gets for one tutor chat message: rendered HTML and ready-made citation links. */
export type TutorView = {
  id: string;
  role: "student" | "tutor" | "staff";
  html: string;
  authorName: string | null;
  createdAt: string;
  escalation: "OPEN" | "ANSWERED" | "CLOSED" | null;
  replyTo: string | null;
  citations: { label: string; title: string; where: string; href: string | null; excerpt: string; web: boolean }[];
};

export function citationHref(c: Citation, slug: string, courseSlug: string) {
  if (c.kind === "web") return c.url ?? null;
  if (c.lessonId) return schoolPath(slug, `/learn/${courseSlug}/${c.lessonId}`);
  if (c.fileKey) return `${fileUrl(c.fileKey)}${c.page ? `#page=${c.page}` : ""}`;
  return c.url ?? null;
}

export function toView(
  m: { id: string; role: "student" | "tutor" | "staff"; body: string; citations: Citation[]; createdAt: Date; authorName: string | null; escalation: TutorView["escalation"]; replyTo?: string | null },
  slug: string,
  courseSlug: string,
): TutorView {
  const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  return {
    id: m.id,
    role: m.role,
    // Students' own words are shown as plain text; AI and staff answers get Markdown and maths.
    html: m.role === "student" ? escape(m.body).replace(/\n/g, "<br>") : m.role === "tutor" ? markCitations(renderRich(m.body)) : renderRich(m.body),
    authorName: m.authorName,
    createdAt: m.createdAt.toISOString(),
    escalation: m.escalation,
    replyTo: m.replyTo ? (m.replyTo.length > 120 ? `${m.replyTo.slice(0, 117)}…` : m.replyTo) : null,
    citations: (m.citations ?? []).map((c) => ({
      label: c.label,
      title: c.title.replace(/^.*? › /, ""),
      where: [c.page ? `page ${c.page}` : "", c.start !== undefined ? `at ${formatTimestamp(c.start)}` : ""].filter(Boolean).join(", "),
      href: citationHref(c, slug, courseSlug),
      excerpt: c.excerpt,
      web: c.kind === "web",
    })),
  };
}
