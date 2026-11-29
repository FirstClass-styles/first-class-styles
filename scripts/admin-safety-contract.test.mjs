import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const adminApi = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const adminPage = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
const closuresApi = readFileSync(new URL("../app/api/admin/closures/route.ts", import.meta.url), "utf8");

test("deposit controls are shown only for an unverified pending-payment appointment", () => {
  assert.match(adminPage, /a\.status === "pending_payment" && a\.deposit_status === "pending"/);
});

test("server delegates appointment actions to the tested conditional action planner", () => {
  assert.match(adminApi, /buildAppointmentActionPlan\(body\.action \|\| "", previous\)/);
  assert.match(adminApi, /\.\.\.plan\.filters/);
  assert.match(adminApi, /rows\.length === 0\) return replyError\("This appointment changed while the action was being processed[\s\S]*?409\)/);
});

test("test cancellation suppresses customer email", () => {
  assert.match(adminApi, /changed && previous\.customer_email && body\.action !== "cancel_test"/);
});

test("permanent deletion is restricted to cancelled records marked as tests", () => {
  assert.match(adminApi, /checked\[0\]\.status !== "cancelled" \|\| !String\(checked\[0\]\.customer_notes \|\| ""\)\.startsWith\("\[TEST RECORD\]"\)/);
  assert.match(adminApi, /customer_notes: "eq\." \+ checked\[0\]\.customer_notes/);
});

test("shared action planner protects pending deposits and compares previous notes", () => {
  const actionPlanner = readFileSync(new URL("../lib/admin-appointment-actions.mjs", import.meta.url), "utf8");
  assert.match(actionPlanner, /previous\.status !== "pending_payment" \|\| previous\.deposit_status !== "pending"/);
  assert.match(actionPlanner, /status: "eq\.pending_payment", deposit_status: "eq\.pending"/);
  assert.match(actionPlanner, /customer_notes: previous\.customer_notes === null \? "is\.null" : "eq\." \+ previous\.customer_notes/);
});

test("email-suppressed test cancellation requires explicit typed confirmation in the dashboard", () => {
  assert.match(adminPage, /TEST-ONLY ACTION: Cancel this fake appointment[\s\S]*?window\.prompt\(['"]To confirm this is a fake appointment, type TEST RECORD exactly:/);
  assert.match(adminPage, /confirmation !== "TEST RECORD"[\s\S]*?Test cancellation was not completed/);
});

test("closure reads and writes require an authenticated admin session", () => {
  assert.match(closuresApi, /export async function GET\(request: NextRequest\) \{\s*if \(!validAdminSession\(request\)\)/);
  assert.match(closuresApi, /export async function POST\(request: NextRequest\) \{\s*if \(!sameOrigin\(request\)\)[\s\S]*?if \(!validAdminSession\(request\)\)/);
  assert.match(closuresApi, /export async function DELETE\(request: NextRequest\) \{\s*if \(!sameOrigin\(request\)\)[\s\S]*?if \(!validAdminSession\(request\)\)/);
});
