import test from "node:test";
import assert from "node:assert/strict";
import { buildAppointmentActionPlan } from "../lib/admin-appointment-actions.mjs";

const pending = { status: "pending_payment", deposit_amount: 25, deposit_status: "pending", customer_notes: null };
const cancelled = { status: "cancelled", deposit_status: "pending", customer_notes: "client requested cancellation" };

test("verifies only a pending $25 deposit and atomically requires pending state", () => {
  const plan = buildAppointmentActionPlan("verify_deposit", pending);
  assert.deepEqual(plan.update, { deposit_status: "verified", status: "confirmed" });
  assert.deepEqual(plan.filters, { status: "eq.pending_payment", deposit_status: "eq.pending" });
});


test("refuses verification when the recorded deposit is below $25", () => {
  const plan = buildAppointmentActionPlan("verify_deposit", { ...pending, deposit_amount: 20 });
  assert.equal(plan.status, 409);
  assert.match(plan.error, /exactly \$25/);
});

test("refuses verification when the deposit amount is missing or malformed", () => {
  for (const deposit_amount of [null, undefined, "25", Number.NaN]) {
    const plan = buildAppointmentActionPlan("verify_deposit", { ...pending, deposit_amount });
    assert.equal(plan.status, 409);
  }
});

test("rejects only a pending deposit and releases the booking", () => {
  const plan = buildAppointmentActionPlan("reject_deposit", pending);
  assert.deepEqual(plan.update, { deposit_status: "rejected", status: "cancelled" });
});

test("refuses duplicate verification after the deposit state changes", () => {
  const plan = buildAppointmentActionPlan("verify_deposit", { ...pending, deposit_status: "verified", status: "confirmed" });
  assert.equal(plan.status, 409);
});

test("cancellation filters include the exact previous notes to prevent stale overwrites", () => {
  const plan = buildAppointmentActionPlan("cancel", { ...pending, customer_notes: "latest note" });
  assert.equal(plan.filters.customer_notes, "eq.latest note");
  assert.equal(plan.filters.status, "eq.pending_payment");
});

test("cancellation uses an explicit null filter when notes were empty", () => {
  const plan = buildAppointmentActionPlan("cancel", pending);
  assert.equal(plan.filters.customer_notes, "is.null");
});

test("test cancellation marks the record and preserves its existing notes", () => {
  const plan = buildAppointmentActionPlan("cancel_test", { ...pending, customer_notes: "internal note" });
  assert.deepEqual(plan.update, { status: "cancelled", customer_notes: "[TEST RECORD] internal note" });
});

test("mark-test is restricted to cancelled records and guards against stale notes", () => {
  const allowed = buildAppointmentActionPlan("mark_test", cancelled);
  assert.deepEqual(allowed.update, { customer_notes: "[TEST RECORD] client requested cancellation" });
  assert.equal(allowed.filters.customer_notes, "eq.client requested cancellation");
  assert.equal(buildAppointmentActionPlan("mark_test", pending).status, 409);
});

test("refuses test-cancelling an already cancelled appointment", () => {
  assert.equal(buildAppointmentActionPlan("cancel_test", cancelled).status, 409);
});

test("rejects unknown actions", () => {
  assert.equal(buildAppointmentActionPlan("send_money", pending).status, 400);
});

test("refuses to add a duplicate test-record marker", () => {
  const alreadyMarked = { ...cancelled, customer_notes: "[TEST RECORD] client requested cancellation" };
  assert.equal(buildAppointmentActionPlan("mark_test", alreadyMarked).status, 409);
});
