import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

export type JobStatus = { ok: boolean; at: string; detail: string } | null;

/** Last backup and restore-test results, written by ops/backup.sh into the backups folder. */
export async function backupStatus() {
  const dir = process.env.BACKUP_STATUS_DIR ?? path.join(process.cwd(), "backups");
  const read = async (name: string): Promise<JobStatus> => {
    try {
      const j = JSON.parse(await readFile(path.join(dir, name), "utf8"));
      return { ok: !!j.ok, at: String(j.at ?? ""), detail: String(j.detail ?? "") };
    } catch {
      return null;
    }
  };
  const [backup, verify] = await Promise.all([read("last-backup.json"), read("last-verify.json")]);
  return { backup, verify };
}

/** A backup older than 36 hours means the nightly job isn't running. */
export const backupIsStale = (s: JobStatus, now = Date.now()) => !s || now - Date.parse(s.at) > 36 * 3600_000;
