/** Central place for runtime configuration. Read lazily so builds don't need secrets. */
export const env = {
  get appUrl() {
    return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  },
  get appName() {
    return process.env.APP_NAME ?? "Learnify";
  },
  get timezone() {
    return process.env.APP_TIMEZONE ?? "Africa/Lagos";
  },
  get secureCookies() {
    return this.appUrl.startsWith("https://");
  },
  get storageDriver(): "local" | "s3" {
    return process.env.STORAGE_DRIVER === "s3" ? "s3" : "local";
  },
  get uploadDir() {
    return process.env.UPLOAD_DIR ?? "./uploads";
  },
  get maxUploadMb() {
    return Number(process.env.MAX_UPLOAD_MB ?? 50);
  },
  get mailFrom() {
    return process.env.MAIL_FROM ?? "Learnify <no-reply@learnify.local>";
  },
  get cronSecret() {
    return process.env.CRON_SECRET ?? "";
  },
  get allowSchoolRequests() {
    return process.env.ALLOW_SCHOOL_REQUESTS !== "false";
  },
};
