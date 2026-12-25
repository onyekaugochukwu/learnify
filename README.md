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

**AI (each school uses its own provider key)**
- **AI settings** (school admins):
  - Choose a chat model: OpenAI, Anthropic, DeepSeek, OpenRouter, Groq, Together, Mistral, Ollama, any OpenAI-compatible server, or Mock for testing.
  - Choose embeddings: built-in (free, runs on the server), an embeddings API, or off.
  - Optionally turn on web search (Tavily, Brave or SearXNG) with an allowed-sites list.
  - Every provider has a **Test connection** button. Keys are encrypted at rest and never sent back to the browser.
- **Knowledge base** (a tab on each course):
  - Every lesson is indexed automatically when saved: text, notes, assignment briefs and the text of PDF lessons. Quiz questions are left out on purpose.
  - Staff can add pasted text, PDFs (cited by page), web pages, and `.vtt`/`.srt` lecture transcripts (cited by time).
  - A source can be marked **staff only**: it's used for drafted replies but never quoted to students.
  - Admins can share a source with every course in the school.
  - A search box shows exactly which passages the AI would read for a question.
- **AI tutor** (turned on per school under AI settings):
  - A private chat in every lesson for students with active access. It answers from that course's knowledge base, with numbered sources linking to the lesson, the PDF page or the web page, and writes maths with KaTeX.
  - Every answer is labelled as an unchecked AI answer.
  - **Ask my instructor** sends the question and the AI's answer to the instructor, under **AI review → Tutor questions**. Their reply appears in the student's chat and is emailed.
  - Limits: answers per student per day, an optional school-wide daily cap to control the bill, and optional web search with its own per-student cap.
  - Staff can read every tutor chat, and students are told so.
- **AI-drafted discussion replies** (turned on per school under AI settings):
  - When a student starts a lesson discussion, the AI drafts a reply from the course material, including staff-only sources such as answer keys.
  - The draft appears under **AI review** for staff only. A reviewer presses **Review** to claim it, and others see who has it until the claim expires.
  - The reviewer then either approves it as-is or edited, or rejects it and optionally posts their own answer. **Nothing is posted without approval.**
  - Approved replies post under the reviewer's name, labelled "Drafted with AI · checked by …", with their sources. Markers for staff-only sources are removed automatically, and the student is emailed.

**Live huddles** (staff-led)
- A course's instructor or a school admin presses **Start live huddle** in the lesson player, or **Go live** from the course page. They get audio, plus optional camera and screen sharing.
- Students with active access see **Live huddle · Join** appear in their open lesson straight away, and a **Live now** banner on their dashboard.
- Calls go directly between browsers, for up to 8 people by default. Calls with more people stay on Zoom, Meet or Zoho.
- Mute, camera, screen share, a full-window view, Leave, and **End for everyone** for staff.
- A huddle ends when the last staff member leaves. Huddles aren't recorded.

**Code-alongs** (staff-led, ported from Accord's PairPal)
- A course's instructor or a school admin presses **Start code-along** in the lesson player. That opens a shared code editor in **Python**, **R** or **SQL** (SQLite, DuckDB or PostgreSQL), for up to 30 people.
- **Joining:** students with access see **Code-along · Join** appear in their open lesson, and a **Live now** banner on their dashboard.
- **Editing together:** everyone types in the same editor and sees everyone else's cursor with their name. Anyone can press **Run** (or Ctrl+Enter), and everyone sees the output: printed text, tables, plots, errors with plain-English hints, and `input()` questions that anyone can answer.
- **Locking:** staff can tick **Lock editor for students** so students watch and follow instead of typing.
- **Language and files:** staff pick the language. The host can add a data file (a CSV, say) for the code to read; in SQL it becomes a table.
- **Afterwards:** when the code-along ends, its code is saved on the lesson as **Code from the code-along**, with a Copy button. Staff can hide it from students. Starting again on the same lesson picks the code up where it was left.
- **Where code runs:** in the browser of the member of staff hosting the session, never on the server. Their browser opens [pycode](https://github.com/onyekaugochukwu/pycode), [arr](https://github.com/onyekaugochukwu/arr) or [dbify](https://github.com/onyekaugochukwu/dbify) in a hidden frame, so the same packages and hints are available as in those apps.
- **Hosting:** staff can pass hosting to another member of staff. If the host leaves, it moves to the member of staff who has been there longest. The session ends when the last member of staff leaves.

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
| Code-alongs | Yjs shared document kept by the realtime service, CodeMirror 6 editor with everyone's cursors. Code runs in the host's browser through the pycode / arr / dbify runner protocol (postMessage). Sessions and final code in `code_alongs` |
| Live huddles | WebRTC mesh in the browser (ported from Accord). A small Socket.IO service (`realtime/`, port 3001) only introduces people; it checks a short-lived pass signed with `APP_SECRET`. Optional coturn relay |
| AI search | Postgres full-text search + embeddings, fused by reciprocal rank (ported from Accord). The built-in embedding model (bge-small-en-v1.5 on onnxruntime) downloads once (~35 MB) into the `models` volume |
| Deploy | `docker compose`: app + Postgres + an hourly reminder job |

## Quick start (Docker, any VPS)

```bash
git clone https://github.com/onyekaugochukwu/learnify.git && cd learnify
cp .env.example .env          # set APP_URL, POSTGRES_PASSWORD, CRON_SECRET, APP_SECRET, SMTP_*
docker compose up -d --build  # migrations run automatically on start

# Create your platform admin account (prints a temporary password)
docker compose exec app node scripts/create-superadmin.js you@example.com "Your" "Name"
```

Open `APP_URL`, sign in, and you'll see **Platform admin** in the header.

**HTTPS.** Put a reverse proxy in front of the app (port 3000) and the realtime service (port 3001). Browsers only allow microphones and cameras on HTTPS. With Caddy:

```
learn.example.com {
  handle /socket.io/* {
    reverse_proxy localhost:3001
  }
  handle {
    reverse_proxy localhost:3000
  }
}
```

If you'd rather give the realtime service its own subdomain, set `REALTIME_PUBLIC_URL=https://live.example.com` and proxy that subdomain to port 3001.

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

## AI set-up

Each school admin opens **Admin → AI settings**, picks a chat provider, pastes their own API key and presses **Test connection**. The platform never pays for or sees schools' AI usage.

- **APP_SECRET** must be set before anyone can save a key. Keys are encrypted with it, so keep a copy. If it changes, schools have to re-enter their keys.
- **Built-in embeddings** are the default in Docker. The model downloads on first use (about 35 MB) and needs about 200 MB of memory. For servers without internet access, put `model_quantized.onnx` and `tokenizer.json` from `Xenova/bge-small-en-v1.5` in a folder and set `EMBED_MODEL_DIR`.
- **Self-hosted models** (Ollama on the same machine): set `AI_ALLOW_PRIVATE_URLS=true` and use `http://host.docker.internal:11434/v1`. On a shared platform, leave it `false`. That blocks provider URLs and web pages on the server's own network, so a school admin can't make the server call internal services.
- The `maintenance` container calls `/api/cron/embeddings` hourly, to catch up on passages that couldn't be embedded straight away.

## Live huddles: network notes

Huddle audio and video go directly between browsers; the server only introduces them. That works on most home and mobile networks. Strict networks (offices, some carriers) need a **TURN relay**:

1. In `.env`, set `TURN_SECRET` (`openssl rand -hex 32`), `TURN_EXTERNAL_IP` (the server's public IPv4), and `TURN_URLS` / `STUN_URLS`, as shown in `.env.example`.
2. Open ports `3478/udp`, `3478/tcp` and `49160-49200/udp`.
3. Start the relay with `docker compose --profile huddles up -d`.

Each person gets a relay login that lasts 12 hours, made from `TURN_SECRET`, so the secret never reaches a browser. The relay refuses to forward into private network ranges. To check it works, set `HUDDLE_RELAY_ONLY=1` for a while: every call then goes through the relay, and fails if the relay can't be reached.

## Code-alongs: runners

- **Where runners load from:** `PAIR_PYTHON_URL`, `PAIR_R_URL` and `PAIR_SQL_URL`. They default to the public GitHub Pages copies of pycode, arr and dbify. To host them yourself, build those repos and point the settings at your copies; leave one empty to turn that language off.
- **What a code-along needs:** the realtime service (see Live huddles above). Set `CODE_ALONGS_ENABLED=false` to hide code-alongs.
- **Limits in an embedded frame:** pycode and arr can't stop running code cleanly, so **Stop** restarts the language and the variables are lost. R's `readline()` doesn't work in the frame. Python's `input()` works in Chrome and Edge.

## Renewals

Learnify has no payments, so renewing is a conversation with the school, made as short as possible:

1. **Learners** see **Renew my access** on expired courses (on the dashboard and on locked lessons), and **Renew early** when access ends within 5 days. The "access ends soon" email links there too.
2. The **Renew** page shows the school's price and how to pay (**School settings → How to get or renew a code**). A **WhatsApp** button opens a chat with the school, with a message naming the course and learner already typed (set the number in School settings). **Let them know** emails the school's admins and the course's instructor; replying reaches the learner. Asking again within 12 hours only updates the note.
3. Admins see **Renewal requests** (with a count in the menu and on Overview). Once paid, **Payment received: send code** creates a one-off code for that course and emails it with a one-tap redeem link. Two admins can't both send one. The new days stack on top of any time left, and progress is kept.

A request also closes by itself when the learner redeems any code for that course.

## Reports

**Admin → Reports** (owners, admins and instructors; instructors see only their own courses):
- **Filters:** a period (last 7, 30 or 90 days, 12 months, or custom dates), a course, and a code batch.
- **Access:** learners with access now, new learners, renewals (a learner's second or later code), active learners, and how many are at risk.
- **Learning:** lessons completed, time in lessons, average quiz score and pass rate, assignments with average grade and grading time, and certificates.
- **Charts** of the above over time, by day, week or month depending on the period. Each has hover details and a table view.
- **Tables:**
  - Courses: progress, finishers and time spent.
  - **Learners at risk:** access ending within 7 days with under 80% done, or inactive for 7 days.
  - Code batches: how many codes were used and renewed.
  - Huddles and code-alongs with attendance, and the AI tutor and drafted replies.
- **CSV downloads** for every table and the timeline. Cells that a spreadsheet would run as formulas are neutralised.

**Course → Insights** (admins and the course's instructor):
- **Where learners stop:** lesson by lesson, the share of learners who completed it. The biggest drop is marked.
- **Hardest quiz questions**, from learners' first attempts, with the wrong answer chosen most.
- **What learners ask the AI tutor**, grouped by lesson, with frequent words. Learners' names are left out.
- **Assignments:** submitted, graded, average grade and time to grade.

**Learners** see **Your progress** on their dashboard:
- A learning streak, lessons this week, time learning in the last 7 days, quiz average and certificates.
- A chart of lessons per week over the last 8 weeks.
- For each course, how many lessons a week will finish it before access ends, and whether their recent pace gets there.

**Super-admins** get **Platform admin → Insights**: totals across schools, codes redeemed and active learners over time, and one row per school (courses, learners with access, redemptions, activity, certificates, AI tokens, last learner visit).

The Students page also shows each learner's last activity and time per course.

**Nudges:**
- From **Learners at risk** on the Reports page, staff press **Nudge** next to a learner, or **Nudge all**.
- They edit a short email with placeholders (`{first_name}`, `{course}`, `{progress}`, `{days_left}`, `{ends_on}`, `{school}`, `{link}`) and see a preview for a real learner before sending. Admins can save the wording as the school's default.
- Replies go to the member of staff who sent it.
- A learner nudged about a course in the last 3 days is skipped. Each member of staff can send up to 500 a day.
- Every email has a link to stop reminders like it. Learners can also change this under Account.

**Weekly summary** for owners, admins and instructors:
- Sent every Monday at 07:00 in `APP_TIMEZONE`; set `DIGEST_DAY` (0 = Sunday) and `DIGEST_HOUR` to change it.
- Covers last week's new learners, renewals, activity, lessons, certificates and quiz average, then what's waiting (grading, tutor questions, drafted replies, access ending) and the learners at risk.
- Instructors see only their own courses. It's skipped when there's nothing to report.
- Anyone can stop it from the email or from Account.

## Learner activity (for reports)

Learnify records a little learner activity so schools can see who is keeping up:
- **Lesson opens:** one row per learner, lesson and day.
- **Time in lessons:** approximate. An open lesson sends a heartbeat every 30 seconds while its tab is visible and the learner is active, or while a video is playing. The server credits at most 60 seconds per heartbeat and 4 hours per lesson per day.
- **Last seen:** when each member last used the school.
- **Live sessions:** who joined each huddle and code-along, and when they left.

Staff activity isn't recorded. Everything is deleted with the learner's account. Mention it in your school's privacy notice.

## Your data

- **Learners and staff:** **Account → Your data → Download my data** gives a JSON file of everything Learnify holds about them: access, codes redeemed, progress, quiz answers, assignments, certificates, discussion posts, AI tutor chats, reminders received, activity and sign-in sessions. It holds no other person's personal data.
- **Deleting an account:** **Delete my account** asks for the password and a typed DELETE, then removes the account and everything tied to it, including uploaded assignment files. Certificates stop verifying, so the page suggests downloading data and PDFs first. Other people's replies to their posts stay, moved to the top level, and the school's activity log records only that "a member deleted their account". School owners must hand the school to someone else first, and the last platform admin can't delete themselves.
- **Schools:** **School settings → Export everything** (owner only) downloads a zip of every record as CSV, with every lesson's text as Markdown. It covers courses, members, codes, access, progress, quiz answers, assignments, certificates, discussions, AI tutor questions, activity, live sessions, nudges, renewals and the activity log. Uploaded files are listed in files.csv. AI keys, sessions and password data are never included. Each export is logged.

## Backups

The `backup` service (started with the rest) saves:
- **Every night** at `BACKUP_HOUR` (default 2am in `APP_TIMEZONE`):
  - a compressed database dump to `./backups/db/`;
  - the uploaded files to `./backups/uploads/`;
  - both kept for `BACKUP_KEEP_DAYS` (default 14).
- **Every Sunday:** it restores the newest dump into a scratch database and checks it. A backup you've never restored isn't a backup.

**Platform admin → System** shows the last backup and the last restore test. Failures go to `ALERT_WEBHOOK_URL`.

**Off-site copy (recommended):** a server can be lost with its disk. Set `RCLONE_REMOTE` (for example `backups:my-bucket/learnify`) and the matching `RCLONE_CONFIG_BACKUPS_*` settings for S3, Backblaze B2, Cloudflare R2, Google Drive and others (see `.env.example`). Then run `docker compose --profile offsite up -d`. It copies `./backups` every 6 hours.

**Run one now:** `docker compose exec backup sh /ops/backup.sh run` (and `… verify` to test it).

**Restoring:**
1. `docker compose stop app realtime maintenance`
2. `docker compose exec backup sh /ops/backup.sh restore /backups/db/learnify-YYYYMMDD-HHMM.dump` (it asks you to type RESTORE).
3. For uploaded files: `docker compose run --rm -v learnify_uploads:/restore alpine tar -xzf /backups/uploads/uploads-YYYYMMDD-HHMM.tar.gz -C /restore` (with `./backups` mounted, or copy the file in).
4. `docker compose up -d`

Practise this on staging (docs/STAGING-CHECKLIST.md) before you need it.

## Error alerts

Set either or both in `.env`:
- `ALERT_WEBHOOK_URL`: a Slack, Discord or Microsoft Teams incoming webhook, or anything that accepts JSON.
- `ALERT_EMAIL`: an address to email.

You're then told about:
- server errors in the app (where, the error, and an error ID to find in the log, never form data or cookies);
- crashes in the realtime service;
- failed hourly jobs, backups, restore tests and off-site copies.

The same error is sent at most every 15 minutes, and at most 20 alerts go out an hour. Check it with **Platform admin → System → Send a test alert**.

Alerts can't tell you the whole server is down, so also point an outside uptime check at `/api/health`.

## Before real schools join

Work through **docs/STAGING-CHECKLIST.md** on a staging copy. It covers what automated tests here can't: real email delivery, a real AI key, huddles across mobile networks and the TURN relay, the real code runners, backups and a restore drill, and alerts.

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
