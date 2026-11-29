export function buildAppointmentActionPlan(action, previous) {
  if (!previous || typeof previous !== "object") {
    return { error: "Appointment not found.", status: 404 };
  }

  let update;
  let filters;

  if (action === "verify_deposit" || action === "reject_deposit") {
    if (action === "verify_deposit" && (typeof previous.deposit_amount !== "number" || !Number.isFinite(previous.deposit_amount) || previous.deposit_amount !== 25)) {
      return { error: "The deposit amount must be exactly $25 before this appointment can be confirmed.", status: 409 };
    }
    if (previous.status !== "pending_payment" || previous.deposit_status !== "pending") {
      return {
        error: action === "verify_deposit"
          ? "Only a booking awaiting its first deposit verification can be confirmed."
          : "Only a booking awaiting its first deposit verification can be rejected here.",
        status: 409,
      };
    }
    update = action === "verify_deposit"
      ? { deposit_status: "verified", status: "confirmed" }
      : { deposit_status: "rejected", status: "cancelled" };
    filters = { status: "eq.pending_payment", deposit_status: "eq.pending" };
  } else if (action === "cancel" || action === "cancel_test") {
    if (action === "cancel_test" && previous.status === "cancelled") {
      return { error: "This appointment is already cancelled.", status: 409 };
    }
    update = action === "cancel"
      ? { status: "cancelled" }
      : { status: "cancelled", customer_notes: "[TEST RECORD] " + (previous.customer_notes || "") };
    filters = {
      status: "eq." + previous.status,
      deposit_status: "eq." + previous.deposit_status,
      customer_notes: previous.customer_notes === null ? "is.null" : "eq." + previous.customer_notes,
    };
  } else if (action === "mark_test") {
    if (previous.status !== "cancelled") {
      return { error: "Cancel the appointment before marking it as a test record.", status: 409 };
    }
    if ((previous.customer_notes || "").startsWith("[TEST RECORD]")) {
      return { error: "This appointment is already marked as a test record.", status: 409 };
    }
    update = { customer_notes: "[TEST RECORD] " + (previous.customer_notes || "") };
    filters = {
      status: "eq.cancelled",
      customer_notes: previous.customer_notes === null ? "is.null" : "eq." + previous.customer_notes,
    };
  } else {
    return { error: "Choose a valid appointment action.", status: 400 };
  }

  return { update, filters };
}
