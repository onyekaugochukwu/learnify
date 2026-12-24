import "server-only";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

/**
 * Storage keys (the route /api/files/<key> authorizes by prefix):
 *   public/<schoolId>/...                      logos, course covers (anyone)
 *   course/<schoolId>/<courseId>/...           lesson files (enrolled students + staff)
 *   submission/<schoolId>/<lessonId>/<userId>/... assignment uploads (owner + staff)
 *   signature/<userId>/...                     instructor signatures (owner, used in PDFs)
 */

let s3: S3Client | null = null;
function s3Client() {
  if (!s3) {
    s3 = new S3Client({
      region: process.env.S3_REGION ?? "auto",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
          : undefined,
    });
  }
  return s3;
}
const bucket = () => {
  const b = process.env.S3_BUCKET;
  if (!b) throw new Error("S3_BUCKET is not set");
  return b;
};

function localPath(key: string) {
  const root = path.resolve(env.uploadDir);
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export function safeFileName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-120) || "file";
}

export async function putObject(key: string, data: Buffer, contentType: string) {
  if (env.storageDriver === "s3") {
    await s3Client().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: data, ContentType: contentType }));
    return;
  }
  const p = localPath(key);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, data);
}

export async function deleteObject(key: string | null | undefined) {
  if (!key) return;
  try {
    if (env.storageDriver === "s3") await s3Client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    else await rm(localPath(key), { force: true });
  } catch (err) {
    console.error("[storage] delete failed", key, err);
  }
}

export async function readObject(key: string): Promise<Buffer | null> {
  try {
    if (env.storageDriver === "s3") {
      const out = await s3Client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
      return Buffer.from(await out.Body!.transformToByteArray());
    }
    return await readFile(localPath(key));
  } catch {
    return null;
  }
}

/** For S3: a short-lived signed URL. For local: a web stream of the file. */
export async function openObject(key: string, downloadName?: string) {
  if (env.storageDriver === "s3") {
    const url = await getSignedUrl(
      s3Client(),
      new GetObjectCommand({
        Bucket: bucket(),
        Key: key,
        ResponseContentDisposition: downloadName ? `inline; filename="${safeFileName(downloadName)}"` : undefined,
      }),
      { expiresIn: 300 },
    );
    return { kind: "redirect" as const, url };
  }
  const p = localPath(key);
  const info = await stat(p).catch(() => null);
  if (!info) return null;
  const stream = Readable.toWeb(createReadStream(p)) as ReadableStream;
  return { kind: "stream" as const, stream, size: info.size };
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export type UploadRules = { maxMb?: number; images?: boolean; types?: string[] };

/** Validates and stores an uploaded File; returns null when no file was sent. */
export async function saveUpload(file: File | null, prefix: string, rules: UploadRules = {}) {
  if (!file || typeof file === "string" || file.size === 0) return null;
  const maxMb = rules.maxMb ?? env.maxUploadMb;
  if (file.size > maxMb * 1024 * 1024) throw new Error(`File is too large (max ${maxMb} MB).`);
  if (rules.images && !IMAGE_TYPES.includes(file.type)) throw new Error("Upload a PNG, JPG, WebP or GIF image.");
  if (rules.types && !rules.types.includes(file.type)) throw new Error("That file type isn't allowed here.");
  const name = safeFileName(file.name);
  const key = `${prefix}/${randomUUID()}-${name}`;
  await putObject(key, Buffer.from(await file.arrayBuffer()), file.type || "application/octet-stream");
  return { key, name: file.name.slice(0, 200), size: file.size };
}

export const fileUrl = (key: string | null | undefined) => (key ? `/api/files/${key}` : null);

export function contentTypeFor(key: string) {
  const ext = key.split(".").pop()?.toLowerCase();
  return (
    {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      webp: "image/webp",
      gif: "image/gif",
      pdf: "application/pdf",
      mp4: "video/mp4",
      webm: "video/webm",
      txt: "text/plain; charset=utf-8",
      csv: "text/csv",
    }[ext ?? ""] ?? "application/octet-stream"
  );
}
