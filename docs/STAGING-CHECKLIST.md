# Staging checklist

Run through this on a staging server (a copy of production on its own domain, such as `staging.yourdomain.com`) before real schools join. It covers everything that can't be tested without a real server, real network or real accounts. Most steps take a minute or two; the whole list takes about an hour.

Tick each box as you go. If something fails, the **If it fails** line says where to look first.

## 1. Build and start

- [ ] `cp .env.example .env`, then fill in at least `APP_URL`, `APP_SECRET` (`openssl rand -hex 32`), `CRON_SECRET`, `POSTGRES_PASSWORD`, `APP_TIMEZONE` (for example `Africa/Lagos`).
- [ ] `docker compose up -d --build` finishes without errors, and `docker compose ps` shows `app`, `db`, `realtime`, `maintenance` and `backup` running, with `app` **healthy** after about a minute.
- [ ] `curl -s https://staging.yourdomain.com/api/health` returns `{"ok":true}`.
- [ ] `docker compose exec app node scripts/create-superadmin.js you@example.com "Your" "Name"` makes your super-admin account, and you can sign in.

If it fails: `docker compose logs app --tail=100`.

## 2. HTTPS and the realtime service

- [ ] The site loads over **https** with a valid certificate (Caddy gets one automatically).
- [ ] `https://staging.yourdomain.com/socket.io/?EIO=4&transport=polling` returns text starting with `0{` (the realtime service answers through your proxy).

If it fails: check the Caddy config in the README routes `/socket.io/*` to port 3001.

## 3. Email

- [ ] Set `SMTP_*` in `.env` (or use `docker compose --profile mail up -d` and Mailpit at port 8025 first), restart, and sign up a new account: the verification email arrives and its link works.
- [ ] Forgot password sends an email whose link works.
- [ ] Emails don't land in spam (check SPF and DKIM for your sending domain with your email provider).

## 4. A school, end to end

- [ ] Create a school from a second account, approve it in **Platform admin**, add a course with a text lesson, a video lesson (YouTube link), a quiz and an assignment, and publish it.
- [ ] **School settings:** add the price and how to pay, and a WhatsApp number.
- [ ] Create a batch of codes, redeem one as a third (learner) account, and complete the course: a certificate is issued and its PDF downloads.
- [ ] On the learner account, press **Renew my access** (use **Renew early**): the school's admin gets an email, **Payment received: send code** emails the learner a code, and it redeems.

## 5. AI (with a real key)

- [ ] **AI settings:** add a real provider key (Anthropic, OpenAI or another) and press **Test**: it answers.
- [ ] Leave embeddings on **Built-in**: within a few minutes the model downloads (about 130 MB, once) and **Knowledge base** shows all passages ready. If the server can't reach huggingface.co, set `EMBED_MODEL_URL` or switch to an embeddings API.
- [ ] Upload a PDF to a course's knowledge base: it's split into passages.
- [ ] As the learner, ask the **AI tutor** a question about the course: the answer cites the lesson. Use **Ask my instructor**, and answer from **AI review**.
- [ ] Post a discussion question as the learner: a drafted reply appears in **AI review → Drafted replies**; approve it and the learner sees it labelled.

## 6. Live huddles across real networks

- [ ] Start a huddle as the instructor on a laptop; join as the learner **on a phone on mobile data** (not the same Wi-Fi). Both hear each other and see video.
- [ ] Set up the TURN relay (README → Live huddles: network notes), set `HUDDLE_RELAY_ONLY=1`, restart, and repeat: it still works (so the relay works). Then remove `HUDDLE_RELAY_ONLY`.

If it fails: open ports 3478 (UDP and TCP) and 49160–49200 (UDP) in the server's firewall and your hosting provider's.

## 7. Code-alongs with the real runners

- [ ] Start a code-along in **Python**, type `print("hello")` and press Run: "hello" shows for both people. First load takes a while (Python downloads into the browser).
- [ ] Switch to **R** and run `summary(1:10)`; switch to **SQL** and run `select 1 + 1;`.
- [ ] Lock the editor: the learner can't type or run.

If it fails: the browser console (F12) shows whether the runner page loaded. If you host the runners yourself, check `PAIR_*_URL`.

## 8. Reminders, nudges and the weekly summary

- [ ] Wait for the hourly jobs (or run `docker compose exec maintenance sh -c 'curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://app:3000/api/cron/reminders'`): a learner whose access ends within 3 days gets the reminder email.
- [ ] **Reports → Learners at risk → Nudge**: the learner gets it, and replying reaches you. The **Stop reminders like this** link works.
- [ ] Force the weekly summary once: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://staging.yourdomain.com/api/cron/digest?force=1"`.

## 9. Backups, restore and alerts

- [ ] Set `ALERT_WEBHOOK_URL` (a Slack, Discord or Teams incoming webhook) and/or `ALERT_EMAIL`, restart, and press **Platform admin → System → Send a test alert**: it arrives.
- [ ] Run a backup now: `docker compose exec backup sh /ops/backup.sh run`, then `docker compose exec backup sh /ops/backup.sh verify`. **Platform admin → System** shows both as passed.
- [ ] **Practise a real restore on staging** (README → Backups → Restoring): stop the app, restore last night's dump, start it, and check you can sign in and see the course.
- [ ] Optional off-site copy: set `RCLONE_REMOTE` and its `RCLONE_CONFIG_*`, run `docker compose --profile offsite up -d`, and after 6 hours check the files are in your bucket.
- [ ] Set up an outside uptime check (UptimeRobot, Better Stack or similar) on `https://yourdomain.com/api/health`, so you hear if the whole server goes down. Alerts from the app can't tell you that.

## 10. Phones and privacy

- [ ] On a phone: sign in, open a course, open **Course contents**, jump to a later lesson, take a quiz, and open the AI tutor.
- [ ] Add a privacy notice to each school's page that mentions learner activity tracking (README → Learner activity), and check **Account → Download my data** gives you your data.

When every box is ticked, staging matches what production will do. Point production at the same `.env` choices (with its own secrets) and repeat sections 1, 2, 3 and 9 there.
