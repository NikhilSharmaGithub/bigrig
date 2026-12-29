/**
 * Browser-side image prep before upload. Phone and camera photos are often
 * 4-12 MB, which Vercel rejects (request bodies over ~4.5 MB never reach the
 * upload route). Large images are redrawn at up to 1800 px on the long side and
 * re-encoded as WebP/JPEG, which is also much faster to load for shoppers.
 * GIFs and small files are sent untouched.
 */

const MAX_SIDE = 1800;
const SKIP_UNDER_BYTES = 900 * 1024;

export const UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024; // safely under Vercel's 4.5 MB body limit

export async function prepareImageForUpload(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  if (file.size <= SKIP_UNDER_BYTES && /^image\/(jpeg|png|webp)$/.test(file.type)) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // White behind transparent PNGs so JPEG fallback doesn't turn them black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();

    const toBlob = (type: string, q: number) =>
      new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
    const blob = (await toBlob("image/webp", 0.86)) ?? (await toBlob("image/jpeg", 0.88));
    if (!blob || blob.size >= file.size) return file;

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const base = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${base}.${ext}`, { type: blob.type });
  } catch {
    // Unreadable in this browser (e.g. HEIC outside Safari): send as is, the server explains.
    return file;
  }
}

/** Uploads one image to /api/upload; always resolves to a url or a readable error. */
export async function uploadImage(
  file: File,
): Promise<{ url: string } | { error: string }> {
  const prepared = await prepareImageForUpload(file);
  if (prepared.size > UPLOAD_LIMIT_BYTES) {
    return {
      error: `“${file.name}” is still ${(prepared.size / 1048576).toFixed(1)} MB after shrinking. Use an image under 4 MB.`,
    };
  }

  const fd = new FormData();
  fd.append("file", prepared);
  let res: Response;
  try {
    res = await fetch("/api/upload", { method: "POST", body: fd });
  } catch {
    return { error: "Could not reach the server. Check your connection and try again." };
  }

  const text = await res.text();
  let data: { url?: string; error?: string } = {};
  try {
    data = JSON.parse(text);
  } catch {
    /* non-JSON error page */
  }
  if (res.ok && data.url) return { url: data.url };
  if (data.error) return { error: data.error };
  if (res.status === 413) return { error: "That image is too large for the server. Use one under 4 MB." };
  return { error: `Upload failed (server error ${res.status}). Please tell the developer.` };
}
