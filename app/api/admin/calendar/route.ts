import { NextRequest, NextResponse } from "next/server";
import { validAdminSession } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;
const TIME_ZONE = "America/New_York";

function error(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function validDateKey(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function localMidnightUtc(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const represented = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    guess += target - represented;
  }
  return new Date(guess).toISOString();
}
function localDay(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

export async function GET(request: NextRequest) {
  if (!validAdminSession(request)) return error("Please sign in to the admin dashboard.", 401);
  const start = request.nextUrl.searchParams.get("start");
  const end = request.nextUrl.searchParams.get("end");
  if (!validDateKey(start) || !validDateKey(end)) return error("Choose a valid calendar date range.", 400);
  const span = (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000;
  if (span < 1 || span > 45) return error("Calendar range is too large.", 400);
  if (!SUPABASE_URL || !SUPABASE_KEY) return error("Appointment database is not configured.", 503);
  try {
    // Query exact salon-local midnight boundaries, adjusting for EST/EDT.
    const query = new URLSearchParams({
      select: "id,customer_name,customer_phone,service,starts_at,ends_at,status,deposit_status",
      order: "starts_at.asc",
      limit: "1000",
    });
    query.set("and", "(starts_at.gte." + localMidnightUtc(start) + ",starts_at.lt." + localMidnightUtc(end) + ")");
    // Fetch in pages to avoid silently truncating busy historical ranges at 1,000 rows.
    const appointments: unknown[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const pageQuery = new URLSearchParams(query);
      pageQuery.set("limit", String(pageSize));
      pageQuery.set("offset", String(offset));
      const response = await fetch(SUPABASE_URL + "/rest/v1/appointments?" + pageQuery.toString(), {
        cache: "no-store",
        headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY },
      });
      if (!response.ok) {
        console.error("Admin calendar query failed:", response.status);
        return error("Calendar appointments could not be loaded.", 503);
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) return error("Calendar appointments could not be loaded.", 503);
      appointments.push(...rows);
      if (rows.length < pageSize) break;
    }
    const filtered = appointments.filter((a): a is { starts_at: string } =>
      a !== null && typeof a === "object" && "starts_at" in a &&
      typeof a.starts_at === "string" && localDay(a.starts_at) >= start && localDay(a.starts_at) < end
    );
    return NextResponse.json({ appointments: filtered }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("Admin calendar error:", e);
    return error("Calendar appointments could not be loaded.", 503);
  }
}
