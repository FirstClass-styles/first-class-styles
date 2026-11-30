import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const BUCKET = "salon-gallery";

function publicUrl(path: string) {
  return SUPABASE_URL + "/storage/v1/object/public/" + BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/");
}

export async function GET() {
  if (!SUPABASE_URL) return NextResponse.json({ items: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  try {
    const q = new URLSearchParams({
      select: "id,storage_path,source_url,title,alt_text,sort_order,is_featured,is_active,created_at",
      is_active: "eq.true",
      order: "is_featured.desc,sort_order.asc,created_at.asc",
    });
    const response = await fetch(SUPABASE_URL + "/rest/v1/salon_gallery_items?" + q.toString(), {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "" },
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ items: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const rows = await response.json();
    const items = rows.map((row: { id:string; storage_path:string|null; source_url?:string|null; title:string; alt_text:string; sort_order:number; is_featured:boolean; is_active:boolean; created_at:string }) => ({
      id: row.id, title: row.title, alt_text: row.alt_text, sort_order: row.sort_order,
      is_featured: row.is_featured, is_active: row.is_active, created_at: row.created_at,
      url: row.source_url || (row.storage_path ? publicUrl(row.storage_path) : ""),
    }));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } });
  } catch {
    return NextResponse.json({ items: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
