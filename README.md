# Learnify

A multi-school learning platform in the spirit of Thinkific, Teachable and Zoho Classroom, with **no payment processing at all**.

Schools sell access however they like (bank transfer, cash, POS). Then they hand the student an **access code** such as `LRN-8F3K-Q2ZP`. Redeeming it unlocks a course or a bundle for **30 days, counted from the moment it's redeemed**.

## Features

**Students**
- One account works across every school on the platform. A school switcher sits in the sidebar.
- Sign up and redeem in a single step. The code is checked live as you type, with a plain message when it's used, expired or belongs to another school.
- Dashboard shows days left, progress, and an "expires soon" warning. Progress is kept when access lapses.
- Lesson player supports:
  - video (YouTube, Vimeo or Bunny Stream embeds, or an uploaded MP4)
  - text (Markdown), PDF and downloadable files
  - quizzes, assignments and live classes
- Quizzes are auto-graded multiple choice, with a pass mark, an attempt limit and an answer review.
- Assignments are file uploads that instructors grade, with feedback and an email notification.
- Live classes show the meeting link (Zoom, Meet, Jitsi…) plus an "Add to calendar" `.ics` download.
- Each lesson has a discussion thread, with replies and an instructor badge.
- Finishing every lesson issues a PDF certificate automatically. It carries the instructor's uploaded signature and a public verification page at `/certificates/<ID>`.
- Students get a reminder email 3 days before access ends.

**Instructors & school admins**
- Course builder: modules and lessons, reorder, free-preview lessons, attachments, quiz question editor.
- Bundles group several courses under one code.
- Access codes:
  - Create batches: course or bundle, quantity, uses per code, access days (30 by default), optional redeem-by date.
  - Export to CSV and print cut-out code slips.
  - Void unused codes. Extend, revoke or restore a student's access.
- Students: search and filter by status, give access without a code, see progress.
- Grading queue, certificate list (revoke or restore), team roles, school branding (logo, colour, "how to get a code" text) and an activity log.

**Platform super-admin**
- Anyone can request a school. It stays hidden from students until you approve it, and the owner can build courses while waiting.
- Approve, reject (with a note), suspend or reinstate schools. Owners are emailed each time.
- Search users.

## Architecture

| Decision | Choice |
|---|---|
| App | Next.js 16 (App Router, Server Actions), TypeScript, Tailwind CSS 4 |
| Database | PostgreSQL 16 with Drizzle ORM. Migrations live in `drizzle/` |
| Tenancy | Many schools; path-based URLs `/s/<school>`. Every school URL is built by `schoolPath()` in `src/lib/tenancy.ts`, so subdomains can be added later in one place |
| Accounts | One global account. Roles are per school: Owner, Admin, Instructor, Student. Platform super-admins act as Owner everywhere |
| Auth | Email + password (bcrypt), email verification, password reset. Database sessions in an httpOnly cookie. Login, sign-up and redeem are rate-limited in Postgres |
| Access | Access codes → enrollments with `expiresAt`. Redeeming while still active **adds** the days on top. No payments anywhere |
| Files | `STORAGE_DRIVER=local` (Docker volume) or `s3` (Cloudflare R2, AWS S3, MinIO). Every file goes through `/api/files/…`, which checks permissions first |
| Email | Any SMTP server. Without one, emails print to the log |
| Deploy | `docker compose`: app + Postgres + an hourly reminder job |

## Quick start (Docker, any VPS)

```bash
git clone https://github.com/onyekaugochukwu/learnify.git && cd learnify
cp .env.example .env          # set APP_URL, POSTGRES_PASSWORD, CRON_SECRET, SMTP_*
docker compose up -d --build  # migrations run automatically on start

# Create your platform admin account (prints a temporary password)
docker compose exec app node scripts/create-superadmin.js you@example.com "Your" "Name"
```

Open `APP_URL`, sign in, and you'll see **Platform admin** in the header.

**HTTPS.** Put a reverse proxy in front of port 3000. With Caddy the whole config is two lines:

```
learn.example.com {
  reverse_proxy localhost:3000
}
```

Set `APP_URL=https://learn.example.com` so emails and certificate links are correct. Cookies switch to `Secure` automatically when `APP_URL` is https.

**Backups.** Back up the `db-data` volume, for example with `docker compose exec db pg_dump -U learnify learnify > backup.sql`. With local storage, also back up the `uploads` volume.

**Optional demo data.** Run `docker compose exec app node scripts/seed.js`. It creates the Acme Academy demo school with password `learnify-demo` for every account, and only runs on an empty database.

## Local development

```bash
npm install
cp .env.example .env    # set DATABASE_URL to your local Postgres
npm run db:migrate
npm run db:seed         # optional demo data (prints logins and unused codes)
npm run dev
```

| Command | What it does |
|---|---|
| `npm run db:generate` | Create a new migration after editing `src/db/schema.ts` |
| `npm run typecheck` / `npm test` | Type-check / unit tests (codes, access windows, video links) |
| `npm run create-superadmin -- you@example.com "First" "Last"` | Make or promote a platform admin |

## How access codes work

1. A school admin opens **Access codes → New batch** and picks a course or bundle, how many codes, uses per code, access days (30) and an optional redeem-by date.
2. The admin gives a code to a student after payment, using the CSV export or the printable slips.
3. The student redeems the code at sign-up or from their dashboard. The code is locked while it's checked, so a code can never be used more times than allowed.
4. Each course gets an enrollment with `expiresAt = now + 30 days`.
   - If the student is still active, the days are added to the current end date.
   - If access had ended, a fresh window starts and earlier progress is kept.
5. Three days before the end, the reminder job emails the student. When access ends, lessons lock and a "Redeem a code" prompt appears.

Admins can extend, revoke or restore access from the batch page or **Students** page, or grant access without a code. Every action is recorded in the activity log.

## Project layout

```
src/
  app/
    (site)/             platform pages: home, auth, dashboard, account, platform admin, certificates
    s/[school]/         public school site, redeem, course pages
      learn/            student area and lesson player
      admin/            school admin and instructor area
    api/                files, code check, calendar files, reminders, health
  actions/              server actions (auth, access codes, courses, learning, grading, schools)
  db/schema.ts          all tables
  lib/                  auth, tenancy, codes, storage, mail, certificates, formatting
drizzle/                SQL migrations
scripts/                migrate, seed, create-superadmin
```

## Moving to subdomains later

Change `schoolPath()` in `src/lib/tenancy.ts` to return `https://<slug>.<domain>/...`. Then add a `proxy.ts` that rewrites `<slug>.<domain>/*` to `/s/<slug>/*`. Pages and links don't need to change.
