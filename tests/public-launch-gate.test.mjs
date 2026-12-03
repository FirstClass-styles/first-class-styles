import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [homepage, bookingRoute, layout] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../app/api/bookings/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
]);

test("public homepage stays in coming-soon state without exposing booking UI", () => {
  assert.match(homepage, /Coming Soon/);
  assert.match(homepage, /Online booking is not open yet/);
  assert.doesNotMatch(homepage, /bookingForm|Submit Booking Request|fetch\(["']\/api\/bookings/);
});

test("booking availability and submission are closed unless launch is explicitly enabled", () => {
  assert.match(bookingRoute, /process\.env\.PUBLIC_LAUNCH_ENABLED === "true"/);
  assert.match(bookingRoute, /if \(!publicBookingEnabled\(\)\) return launchClosed\(\);/);
  assert.equal((bookingRoute.match(/if \(!publicBookingEnabled\(\)\) return launchClosed\(\);/g) || []).length, 2);
  assert.match(bookingRoute, /Online booking is not open yet/);
});

test("document metadata describes the temporary coming-soon state", () => {
  assert.match(layout, /First Class Styles \| Coming Soon/);
  assert.match(layout, /online booking will open shortly/);
});
