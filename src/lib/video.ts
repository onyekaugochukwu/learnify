/** Converts a pasted video link into an embeddable player URL. */
export function embedUrl(provider: string | null, url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  if (provider === "YOUTUBE" || host.includes("youtube.com") || host === "youtu.be") {
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1);
    else if (u.pathname.startsWith("/embed/")) id = u.pathname.split("/")[2];
    else if (u.pathname.startsWith("/shorts/")) id = u.pathname.split("/")[2];
    else id = u.searchParams.get("v");
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1` : null;
  }
  if (provider === "VIMEO" || host.includes("vimeo.com")) {
    if (host === "player.vimeo.com") return u.toString();
    const id = u.pathname.split("/").filter(Boolean)[0];
    const hash = u.pathname.split("/").filter(Boolean)[1];
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}` : null;
  }
  if (provider === "BUNNY" || host.includes("mediadelivery.net")) {
    if (host === "iframe.mediadelivery.net" || host === "player.mediadelivery.net") return u.toString().replace("/play/", "/embed/");
    return null;
  }
  return null;
}

export const VIDEO_PROVIDERS = [
  { value: "YOUTUBE", label: "YouTube (unlisted)" },
  { value: "VIMEO", label: "Vimeo" },
  { value: "BUNNY", label: "Bunny Stream" },
  { value: "UPLOAD", label: "Uploaded video file" },
] as const;
