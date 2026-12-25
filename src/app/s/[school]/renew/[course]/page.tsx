import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { askRenewalAction } from "@/actions/renewals";
import { db } from "@/db";
import { courses, enrollments } from "@/db/schema";
import { SubmitButton } from "@/components/form";
import { SchoolHeader } from "@/components/school-header";
import { Alert, Card, LinkButton, inputCls } from "@/components/ui";
import { displayName, requireUser } from "@/lib/auth";
import { fmtDate, relative } from "@/lib/format";
import { openRenewal } from "@/lib/renewals";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";
import { whatsappLink } from "@/lib/whatsapp";

export const metadata = { title: "Renew your access" };

const WhatsAppIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
  </svg>
);

export default async function RenewPage({ params, searchParams }: { params: Promise<{ school: string; course: string }>; searchParams: Promise<{ sent?: string; again?: string }> }) {
  const { school: slug, course: courseSlug } = await params;
  const sp = await searchParams;
  const user = await requireUser(schoolPath(slug, `/renew/${courseSlug}`));
  const { school, role } = await loadVisibleSchool(slug);
  const [course] = await db.select().from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.slug, courseSlug))).limit(1);
  if (!course) notFound();
  const [enrollment] = await db.select().from(enrollments).where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, course.id))).limit(1);
  const open = await openRenewal(user.id, course.id);
  const active = !!enrollment && enrollment.status === "ACTIVE" && enrollment.expiresAt > new Date();
  const chat = whatsappLink(school.whatsapp, `Hello ${school.name}, I'd like to ${active ? "extend" : "renew"} my access to "${course.title}". My name is ${displayName(user)} and my email is ${user.email}.`);
  return (
    <>
      <SchoolHeader school={school} user={user} role={role} />
      <main className="mx-auto flex max-w-[720px] flex-col gap-5 px-4 py-10 sm:px-6">
        <div>
          <p className="text-sm text-muted">{course.title}</p>
          <h1 className="text-[30px] font-semibold">{active ? "Keep your access going" : "Renew your access"}</h1>
          <p className="mt-1.5 text-[15px] text-muted">
            {!enrollment
              ? `You haven’t had access to this course yet. ${school.name} can give you a code.`
              : active
                ? `Your access ends on ${fmtDate(enrollment.expiresAt)}. A new code adds its days on top, so renewing early loses nothing.`
                : `Your access ended on ${fmtDate(enrollment.expiresAt)}. Your progress is saved: a new code picks up where you left off.`}
          </p>
        </div>

        {sp.sent && <Alert tone="ok">We’ve told {school.name}. Once they’ve received your payment, they’ll email you a code. You can also redeem it here.</Alert>}
        {sp.again && <Alert tone="info">{school.name} already knows: you asked {open ? relative(open.askedAt) : "recently"}. Your note has been updated.</Alert>}

        <Card className="flex flex-col gap-4 p-6" data-testid="renew-steps">
          <h2 className="text-lg font-semibold">1. Pay {school.name}</h2>
          {school.contactInfo ? (
            <p className="text-[15px] whitespace-pre-line">{school.contactInfo}</p>
          ) : (
            <p className="text-[15px] text-muted">Contact {school.name} for the price and how to pay.</p>
          )}
          {chat && (
            <a href={chat} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-2 rounded-[10px] bg-[#1FA855] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#178A45]" data-testid="renew-whatsapp">
              <WhatsAppIcon /> Message {school.name} on WhatsApp
            </a>
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold">2. Let {school.name} know</h2>
          {open && !sp.sent && !sp.again ? (
            <p className="text-[15px] text-muted">You asked {relative(open.askedAt)}. {school.name} will email you a code once they’ve been paid.</p>
          ) : (
            <p className="text-[15px] text-muted">They’ll get an email and can send your code straight away once they’ve been paid.</p>
          )}
          <form action={askRenewalAction} className="flex flex-col gap-3">
            <input type="hidden" name="school" value={slug} />
            <input type="hidden" name="course" value={course.slug} />
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              A note for them (optional)
              <textarea name="message" rows={3} maxLength={500} defaultValue={open?.message ?? ""} placeholder="e.g. I paid ₦15,000 by transfer this morning, reference 2231" className={`${inputCls} font-normal`} />
            </label>
            <SubmitButton variant={open ? "outline" : "primary"} className="w-fit" data-testid="renew-ask">{open ? "Update my request" : "Let them know"}</SubmitButton>
          </form>
        </Card>

        <Card className="flex flex-wrap items-center justify-between gap-3 p-6">
          <div>
            <h2 className="text-lg font-semibold">3. Redeem your new code</h2>
            <p className="text-[15px] text-muted">It’ll arrive by email. Your progress is kept.</p>
          </div>
          <LinkButton href={schoolPath(slug, "/redeem")} variant="dark">I have a code</LinkButton>
        </Card>
        <p className="text-sm"><Link href={schoolPath(slug, "/learn")} className="font-semibold text-[var(--accent)]">← My courses</Link></p>
      </main>
    </>
  );
}
