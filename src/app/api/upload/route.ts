import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, isUserAdmin } from "@/lib/auth";
import { getVendorForUser } from "@/lib/vendor";

// Vercel rejects request bodies over ~4.5 MB before they reach this route.
const MAX_BYTES = 4 * 1024 * 1024; // 4 MB
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * Accepts an image upload (multipart `file`) and stores it under
 * Vercel Blob (production) or /public/uploads (local), returning its public
 * URL. Admin or vendor sign-in required. Always answers with JSON so the
 * admin screens can show the real reason when an upload fails.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "You are signed out. Sign in again, then retry the upload." },
      { status: 401 },
    );
  }
  // Only the owner and marketplace vendors may upload (not every customer account).
  if (!isUserAdmin(user) && !(await getVendorForUser(user.id))) {
    return NextResponse.json({ error: "Not authorized to upload images." }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "The upload could not be read. The image may be too large; use one under 4 MB." },
      { status: 400 },
    );
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }

  const ext = EXT[file.type];
  if (!ext) {
    return NextResponse.json(
      { error: `“${file.name}” is ${file.type || "an unknown type"}. Only JPG, PNG, WEBP or GIF images are allowed.` },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "Image must be under 4 MB." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const name = `${randomUUID()}.${ext}`;

  // In production (serverless) use Vercel Blob; locally fall back to disk.
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const blob = await put(`uploads/${name}`, buffer, {
        access: "public",
        contentType: file.type,
      });
      return NextResponse.json({ url: blob.url });
    } catch (err) {
      console.error("[upload] Vercel Blob put failed:", err);
      return NextResponse.json(
        { error: "Image storage rejected the upload. Check the Blob store in Vercel (Storage tab) and try again." },
        { status: 502 },
      );
    }
  }

  // No Blob token: only possible on a writable disk (local dev / self-hosted).
  if (process.env.VERCEL) {
    console.error("[upload] BLOB_READ_WRITE_TOKEN is not set on Vercel; uploads cannot be stored.");
    return NextResponse.json(
      {
        error:
          "Image storage is not set up on the website yet. The site owner must create a Blob store in Vercel (Storage tab) and connect it to this project, then redeploy.",
      },
      { status: 503 },
    );
  }
  try {
    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), buffer);
    return NextResponse.json({ url: `/uploads/${name}` });
  } catch (err) {
    console.error("[upload] could not write to disk:", err);
    return NextResponse.json({ error: "Could not save the image on the server." }, { status: 500 });
  }
}
