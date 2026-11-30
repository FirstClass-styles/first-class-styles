import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { validAdminSession, sameOrigin } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY;
const BUCKET = "salon-gallery";
const MAX_BYTES = 4 * 1024 * 1024;

type GalleryItem = {
  id: string; storage_path: string | null; source_url?: string | null; title: string; alt_text: string;
  sort_order: number; is_featured: boolean; is_active: boolean;
  created_at: string; updated_at: string;
};

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function configured() { return Boolean(SUPABASE_URL && SERVICE_KEY); }
async function db(path: string, init?: RequestInit) {
  if (!configured()) throw new Error("Gallery storage is not configured.");
  return fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...init, cache: "no-store",
    headers: { apikey: SERVICE_KEY!, Authorization: "Bearer " + SERVICE_KEY!, "Content-Type": "application/json", Prefer: "return=representation", ...init?.headers },
  });
}
function publicUrl(path: string) {
  return SUPABASE_URL + "/storage/v1/object/public/" + BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/");
}
async function storageDelete(path: string) {
  if (!configured()) return;
  await fetch(SUPABASE_URL + "/storage/v1/object/" + BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/"), {
    method: "DELETE", headers: { apikey: SERVICE_KEY!, Authorization: "Bearer " + SERVICE_KEY! }, cache: "no-store",
  });
}
async function readBoundedFormData(request: NextRequest, maxBytes: number): Promise<FormData> {
  if (!request.body) throw new Error("EMPTY_BODY");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) throw new Error("INVALID_FORM");
  return new Response(body, { headers: { "Content-Type": contentType } }).formData();
}

function imageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP") return "image/webp";
  return null;
}
function shape(row: GalleryItem) {
  return { id: row.id, title: row.title, alt_text: row.alt_text, sort_order: row.sort_order, is_featured: row.is_featured, is_active: row.is_active, created_at: row.created_at, url: row.source_url || (row.storage_path ? publicUrl(row.storage_path) : "") };
}

export async function GET(request: NextRequest) {
  if (!validAdminSession(request)) return fail("Your admin session has expired. Please sign in again.", 401);
  try {
    // Owner-only endpoint returns archived rows too, so the restore workflow can see them.
    const q = new URLSearchParams({ select: "id,storage_path,source_url,title,alt_text,sort_order,is_featured,is_active,created_at,updated_at", order: "is_active.desc,is_featured.desc,sort_order.asc,created_at.asc" });
    const response = await db("salon_gallery_items?" + q.toString());
    if (!response.ok) return fail("The salon gallery is being prepared. Please try again later.", 503);
    const rows = await response.json() as GalleryItem[];
    return NextResponse.json({ items: rows.map(shape) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("The salon gallery is temporarily unavailable.", 503);
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Request origin could not be verified.", 403);
  if (!validAdminSession(request)) return fail("Your admin session has expired. Please sign in again.", 401);
  if (!configured()) return fail("Gallery storage is not configured.", 503);
  const declaredSize = Number(request.headers.get("content-length") || "0");
  if (declaredSize > MAX_BYTES + 128 * 1024) return fail("Images must be smaller than 4 MB after optimization.", 413);
  let form: FormData;
  try {
    form = await readBoundedFormData(request, MAX_BYTES + 128 * 1024);
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") return fail("Images must be smaller than 4 MB after optimization.", 413);
    return fail("Choose a valid image file.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("Choose an image to upload.");
  if (file.size < 1 || file.size > MAX_BYTES) return fail("Images must be smaller than 4 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = imageType(bytes);
  if (!contentType) return fail("Use a genuine JPG, PNG, or WebP image. SVG and other formats are not accepted.");
  const title = String(form.get("title") || file.name.replace(/\.[^.]+$/, "")).trim().slice(0,80);
  const altText = String(form.get("alt_text") || title).trim().slice(0,180);
  if (!title || !altText) return fail("Add a photo title and accessibility description.");
  const ext = contentType === "image/jpeg" ? "jpg" : contentType === "image/png" ? "png" : "webp";
  const path = new Date().toISOString().slice(0,10) + "/" + randomUUID() + "." + ext;
  try {
    const upload = await fetch(SUPABASE_URL + "/storage/v1/object/" + BUCKET + "/" + path, {
      method: "POST",
      headers: { apikey: SERVICE_KEY!, Authorization: "Bearer " + SERVICE_KEY!, "Content-Type": contentType, "x-upsert": "false" },
      body: bytes, cache: "no-store",
    });
    if (!upload.ok) return fail("The image could not be stored. Check that the gallery migration has been applied.", 503);
    const listResponse = await db("salon_gallery_items?select=sort_order&order=sort_order.desc&limit=1");
    if (!listResponse.ok) { await storageDelete(path); return fail("Could not prepare the gallery record.", 503); }
    const latest = await listResponse.json();
    const sortOrder = Array.isArray(latest) && latest.length ? Number(latest[0].sort_order) + 10 : 10;
    const insert = await db("salon_gallery_items", { method: "POST", body: JSON.stringify({ storage_path: path, title, alt_text: altText, sort_order: sortOrder }) });
    if (!insert.ok) { await storageDelete(path); return fail("The photo uploaded but its gallery record could not be saved. Please retry.", 503); }
    const rows = await insert.json() as GalleryItem[];
    return NextResponse.json({ success: true, item: shape(rows[0]) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await storageDelete(path);
    return fail("The image upload failed. Please try again.", 503);
  }
}

export async function PATCH(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Request origin could not be verified.", 403);
  if (!validAdminSession(request)) return fail("Your admin session has expired. Please sign in again.", 401);
  const declaredSize = Number(request.headers.get("content-length") || "0");
  if (declaredSize > 2048) return fail("Request is too large.", 413);
  let body: { id?: string; title?: string; alt_text?: string; sort_order?: number; is_featured?: boolean; is_active?: boolean };
  try { const raw = await request.text(); if (Buffer.byteLength(raw, "utf8") > 2048) return fail("Request is too large.", 413); body = JSON.parse(raw); } catch { return fail("Invalid gallery update."); }
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return fail("Choose a valid gallery image.");
  const update: Record<string, string | number | boolean> = {};
  if (body.title !== undefined) { if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 80) return fail("Photo title must be 1–80 characters."); update.title = body.title.trim(); }
  if (body.alt_text !== undefined) { if (typeof body.alt_text !== "string" || !body.alt_text.trim() || body.alt_text.length > 180) return fail("Photo description must be 1–180 characters."); update.alt_text = body.alt_text.trim(); }
  if (body.sort_order !== undefined) { if (!Number.isInteger(body.sort_order) || body.sort_order < 0 || body.sort_order > 10000) return fail("Invalid gallery order."); update.sort_order = body.sort_order; }
  if (body.is_featured !== undefined) { if (typeof body.is_featured !== "boolean") return fail("Invalid featured setting."); update.is_featured = body.is_featured; }
  if (body.is_active !== undefined) { if (typeof body.is_active !== "boolean") return fail("Invalid archive setting."); update.is_active = body.is_active; }
  if (!Object.keys(update).length) return fail("No gallery changes were provided.");
  update.updated_at = new Date().toISOString();
  try {
    const q = new URLSearchParams({ id: "eq." + body.id, select: "id,storage_path,source_url,title,alt_text,sort_order,is_featured,is_active,created_at,updated_at" });
    if (update.is_featured === true) {
      const featured = await db("rpc/set_salon_gallery_featured", { method: "POST", body: JSON.stringify({ p_id: body.id }) });
      if (!featured.ok) return fail("The featured cover could not be changed. Confirm the gallery migration is installed.", 503);
      const refreshed = await db("salon_gallery_items?" + q.toString());
      if (!refreshed.ok) return fail("The featured cover was changed, but the gallery could not refresh.", 503);
      const rows = await refreshed.json() as GalleryItem[];
      if (!rows.length) return fail("Gallery image not found.", 404);
      return NextResponse.json({ success: true, item: shape(rows[0]) }, { headers: { "Cache-Control": "no-store" } });
    }
    const response = await db("salon_gallery_items?" + q.toString(), { method: "PATCH", body: JSON.stringify(update) });
    if (!response.ok) {
      const message = "The gallery update could not be saved.";
      return fail(message, response.status === 409 ? 409 : 503);
    }
    const rows = await response.json() as GalleryItem[];
    if (!rows.length) return fail("Gallery image not found.", 404);
    return NextResponse.json({ success: true, item: shape(rows[0]) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("The gallery update could not be saved.", 503); }
}
