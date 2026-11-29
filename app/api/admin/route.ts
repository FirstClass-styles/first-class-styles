import { NextRequest, NextResponse } from "next/server";
import { bookingDateTime, sendEmail } from "@/lib/email";
import { adminConfigured, clearAdminSession, sameOrigin, setAdminSession, validAdminSession } from "@/lib/admin-auth";
import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SECRET_KEY;

function replyError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function equalSecret(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function database(path: string, init?: RequestInit) {
  if (!URL || !KEY) throw new Error("The appointment database is not configured.");
  return fetch(URL + "/rest/v1/" + path, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: KEY,
      Authorization: "Bearer " + KEY,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...init?.headers,
    },
  });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return replyError("Request origin could not be verified.", 403);
  if (!adminConfigured()) return replyError("Admin login is not configured yet. Add the two admin environment variables in Vercel.", 503);

  let body: { action?: string; password?: string };
  try {
    const declaredSize = Number(request.headers.get("content-length") || "0");
    if (declaredSize > 2048) return replyError("Request is too large.", 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return replyError("Request is too large.", 413);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return replyError("Invalid request.");
    body = parsed;
  } catch { return replyError("Invalid request."); }

  if (body.action === "logout") {
    const response = NextResponse.json({ success: true });
    clearAdminSession(response);
    return response;
  }

  if (body.action !== "login" || typeof body.password !== "string" || body.password.length > 200) {
    return replyError("Enter your admin password.");
  }

  // Persistent database-backed login throttling (per trusted proxy IP hash).
  // Fail closed if the rate-limit database function is unavailable.
  // Use the hosting platform's authenticated client IP header. Avoid trusting
  // arbitrary client-supplied X-Forwarded-For values when running behind Vercel.
  const clientIp = request.headers.get("x-real-ip")?.trim();
  if (!clientIp) return replyError("Admin sign-in is temporarily unavailable. Please try again later.", 503);
  const rateKey = createHash("sha256").update(clientIp).digest("hex");
  try {
    const rateResponse = await database("rpc/consume_admin_login_attempt", {
      method: "POST",
      body: JSON.stringify({ p_key: rateKey, p_max_attempts: 5, p_window_seconds: 900 }),
    });
    if (!rateResponse.ok) {
      console.error("Admin login rate-limit RPC failed with status:", rateResponse.status);
      return replyError("Admin sign-in is temporarily unavailable. Please try again later.", 503);
    }
    const rateResult = await rateResponse.json();
    if (rateResult !== true) return replyError("Too many login attempts. Please wait 15 minutes before trying again.", 429);
  } catch (error) {
    console.error("Admin login rate-limit check failed.");
    return replyError("Admin sign-in is temporarily unavailable. Please try again later.", 503);
  }

  if (!equalSecret(body.password, process.env.ADMIN_PASSWORD || "")) {
    return replyError("That password is not correct.", 401);
  }

  try {
    const resetResponse = await database("rpc/reset_admin_login_attempts", {
      method: "POST",
      body: JSON.stringify({ p_key: rateKey }),
    });
    if (!resetResponse.ok) console.error("Admin login rate-limit reset failed with status:", resetResponse.status);
  } catch (error) {
    console.error("Admin login rate-limit reset failed.");
  }

  const response = NextResponse.json({ success: true });
  setAdminSession(response);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET(request: NextRequest) {
  if (!validAdminSession(request)) return replyError("Please sign in to the admin dashboard.", 401);
  try {
    const requestedOffset = Number(request.nextUrl.searchParams.get("offset") || "0");
    if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0 || requestedOffset > 1000000) {
      return replyError("Invalid appointment page.", 400);
    }
    const pageSize = 200;
    const query = new URLSearchParams({
      select: "id,customer_name,customer_phone,customer_email,service,starts_at,ends_at,status,deposit_amount,deposit_status,customer_notes,created_at",
      order: "starts_at.desc,id.desc",
      limit: String(pageSize + 1),
      offset: String(requestedOffset),
    });
    const response = await database("appointments?" + query.toString());
    if (!response.ok) {
      console.error("Admin appointments query failed with status:", response.status);
      return replyError("Could not load appointments. Please try again.", 503);
    }
    const rows = await response.json();
    const hasMore = Array.isArray(rows) && rows.length > pageSize;
    const appointments = hasMore ? rows.slice(0, pageSize) : rows;
    return NextResponse.json({
      appointments,
      hasMore,
      offset: requestedOffset,
      pageSize,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Admin appointments error:", error);
    return replyError("Could not connect to the appointment database.", 503);
  }
}

export async function PATCH(request: NextRequest) {
  if (!sameOrigin(request)) return replyError("Request origin could not be verified.", 403);
  if (!validAdminSession(request)) return replyError("Your admin session has expired. Please sign in again.", 401);

  let body: { id?: string; action?: string };
  try {
    const declaredSize = Number(request.headers.get("content-length") || "0");
    if (declaredSize > 1024) return replyError("Request is too large.", 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 1024) return replyError("Request is too large.", 413);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return replyError("Invalid request.");
    body = parsed;
  } catch { return replyError("Invalid request."); }
  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return replyError("Invalid appointment reference.");

  let update: Record<string, string>;
  if (body.action === "verify_deposit") update = { deposit_status: "verified", status: "confirmed" };
  else if (body.action === "reject_deposit") update = { deposit_status: "rejected", status: "cancelled" };
  else if (body.action === "cancel") update = { status: "cancelled" };
  else if (body.action === "cancel_test") update = { status: "cancelled", customer_notes: "[TEST RECORD]" };
  else if (body.action === "mark_test") update = { customer_notes: "[TEST RECORD]" };
  else return replyError("Choose a valid appointment action.");

  try {
    const lookup = new URLSearchParams({
      id: "eq." + body.id,
      select: "id,customer_name,customer_email,service,starts_at,ends_at,status,deposit_status,customer_notes",
    });
    const beforeResponse = await database("appointments?" + lookup.toString());
    if (!beforeResponse.ok) {
      console.error("Admin appointment lookup failed with status:", beforeResponse.status);
      return replyError("The appointment could not be loaded.", 503);
    }
    const beforeRows = await beforeResponse.json();
    if (!Array.isArray(beforeRows) || beforeRows.length === 0) return replyError("Appointment not found.", 404);
    const previous = beforeRows[0];
    if (body.action === "verify_deposit" &&
        (previous.status !== "pending_payment" || previous.deposit_status !== "pending")) {
      return replyError("Only a booking awaiting its first deposit verification can be confirmed.", 409);
    }
    if (body.action === "reject_deposit" &&
        (previous.status !== "pending_payment" || previous.deposit_status !== "pending")) {
      return replyError("Only a booking awaiting its first deposit verification can be rejected here.", 409);
    }
    if (body.action === "mark_test" && previous.status !== "cancelled") return replyError("Cancel the appointment before marking it as a test record.", 409);
    if (body.action === "cancel_test" && previous.status === "cancelled") return replyError("This appointment is already cancelled.", 409);
    if (body.action === "cancel_test") update.customer_notes = "[TEST RECORD] " + (previous.customer_notes || "");
    if (body.action === "mark_test") update.customer_notes = "[TEST RECORD] " + (previous.customer_notes || "");

    const query = new URLSearchParams({
      id: "eq." + body.id,
      ...(body.action === "verify_deposit" || body.action === "reject_deposit"
        ? { status: "eq.pending_payment", deposit_status: "eq.pending" }
        : body.action === "cancel" || body.action === "cancel_test"
          ? {
              status: "eq." + previous.status,
              deposit_status: "eq." + previous.deposit_status,
              customer_notes: previous.customer_notes === null ? "is.null" : "eq." + previous.customer_notes,
            }
          : body.action === "mark_test"
            ? {
                status: "eq.cancelled",
                customer_notes: previous.customer_notes === null ? "is.null" : "eq." + previous.customer_notes,
              }
            : {}),
      select: "id,status,deposit_status",
    });
    const response = await database("appointments?" + query.toString(), {
      method: "PATCH",
      body: JSON.stringify(update),
    });
    if (!response.ok) {
      console.error("Admin appointment update failed with status:", response.status);
      return replyError("The appointment could not be updated.", 503);
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) return replyError("This appointment changed while the action was being processed. Refresh the dashboard and try again.", 409);

    const changed = previous.status !== rows[0].status || previous.deposit_status !== rows[0].deposit_status;
    let emailNotification: "sent" | "failed" | "not_applicable" = "not_applicable";
    if (changed && previous.customer_email && body.action !== "cancel_test") {
      const appointmentTime = bookingDateTime(previous.starts_at);
      let subject = "";
      let message = "";
      if (body.action === "verify_deposit") {
        subject = "Your appointment is confirmed — First Class Styles";
        message = [
          "Hello " + previous.customer_name + ",",
          "",
          "Your $25 deposit has been verified and your appointment at First Class Styles is now confirmed.",
          "",
          "Service: " + previous.service,
          "Appointment: " + appointmentTime,
          "",
          "Please pay the remaining balance in cash at the salon.",
          "We look forward to seeing you!",
          "",
          "First Class Styles",
          "+1 (240) 370-1128",
        ].join("\n");
      } else if (body.action === "reject_deposit") {
        subject = "Update about your salon deposit — First Class Styles";
        message = [
          "Hello " + previous.customer_name + ",",
          "",
          "We could not verify the $25 deposit, so the appointment has been cancelled and the time released for other clients.",
          "Please contact First Class Styles on WhatsApp at +1 (240) 370-1128 if you have already sent payment or need assistance.",
          "",
          "Requested appointment: " + appointmentTime,
          "Service: " + previous.service,
          "",
          "First Class Styles",
        ].join("\n");
      } else {
        subject = "Your salon appointment has been cancelled — First Class Styles";
        message = [
          "Hello " + previous.customer_name + ",",
          "",
          "Your appointment at First Class Styles has been cancelled and the time has been released for other clients.",
          previous.deposit_status === "verified" ? "Your $25 deposit is non-refundable under the salon policy and will be retained." : "No deposit was verified for this appointment.",
          "",
          "Appointment: " + appointmentTime,
          "Service: " + previous.service,
          "",
          "Please contact us on WhatsApp at +1 (240) 370-1128 if you have questions.",
          "",
          "First Class Styles",
        ].join("\n");
      }

      try {
        await sendEmail(previous.customer_email, subject, message);
        emailNotification = "sent";
      } catch (emailError) {
        emailNotification = "failed";
        console.error("Appointment status email failed:", emailError);
      }
    }

    return NextResponse.json({ success: true, appointment: rows[0], email_notification: emailNotification }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Admin appointment update error:", error);
    return replyError("The appointment could not be updated.", 503);
  }
}

export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return replyError("Request origin could not be verified.", 403);
  if (!validAdminSession(request)) return replyError("Your admin session has expired. Please sign in again.", 401);
  const id = request.nextUrl.searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return replyError("Invalid appointment reference.");
  try {
    const check = await database("appointments?id=eq." + encodeURIComponent(id) + "&select=id,status,customer_notes"); if (!check.ok) return replyError("The record could not be checked before deletion.", 503); const checked = await check.json(); if (!Array.isArray(checked) || checked.length === 0) return replyError("Appointment not found.", 404); if (checked[0].status !== "cancelled" || !String(checked[0].customer_notes || "").startsWith("[TEST RECORD]")) return replyError("Only cancelled records explicitly marked as test records can be permanently deleted.", 409); const query = new URLSearchParams({
      id: "eq." + id,
      status: "eq.cancelled",
      customer_notes: "eq." + checked[0].customer_notes,
      select: "id",
    });
    const response = await database("appointments?" + query.toString(), { method: "DELETE" });
    if (!response.ok) {
      console.error("Admin appointment delete failed with status:", response.status);
      return replyError("The test record could not be deleted.", 503);
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) return replyError("Appointment not found.", 404);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Admin appointment delete error:", error);
    return replyError("The test record could not be deleted.", 503);
  }
}
