"use client";

import { useState } from "react";

/**
 * Replaceable welcome portrait slot for the private salon dashboard.
 * Add the approved stylist portrait at public/kemariah-dashboard.jpg when ready.
 */
export default function AdminWelcome() {
  const [imageUnavailable, setImageUnavailable] = useState(false);

  return (
    <section
      aria-label="Salon welcome"
      className="mb-6 overflow-hidden rounded-3xl border border-[#d7b56d]/25 bg-gradient-to-br from-[#211a10] via-[#17130f] to-[#0d0b09] shadow-[0_18px_55px_rgba(0,0,0,.22)]"
    >
      <div className="grid min-h-[230px] md:grid-cols-[1.2fr_.8fr]">
        <div className="flex flex-col justify-center p-6 sm:p-8">
          <p className="text-[10px] font-semibold uppercase tracking-[.24em] text-[#d7b56d]">
            First Class Styles · Salon & Hair Spa
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#faf8f3] sm:text-3xl">
            Welcome back, Kemariah
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#b8afa2]">
            Your salon at a glance. Keep appointments, deposits and the day’s schedule beautifully organized.
          </p>
          <p className="mt-5 text-xs text-[#d7b56d]/85">
            Saturday–Tuesday · 9:00 AM–4:00 PM · Maryland local time
          </p>
        </div>
        <div className="relative min-h-[190px] border-t border-[#d7b56d]/15 bg-[#100e0b] md:min-h-[230px] md:border-l md:border-t-0">
          {!imageUnavailable ? (
            <img
              src="/kemariah-dashboard.jpg"
              alt="Kemariah, stylist at First Class Styles"
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover object-center"
              onError={() => setImageUnavailable(true)}
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <div className="grid h-14 w-14 place-items-center rounded-full border border-[#d7b56d]/45 bg-[#d7b56d]/10 text-xl text-[#e7c982]">
                FC
              </div>
              <p className="mt-4 text-sm font-medium text-[#e8d8b5]">Stylist portrait space</p>
              <p className="mt-1 max-w-xs text-xs leading-5 text-[#91877c]">
                Kemariah’s approved photo will appear here when it is ready.
              </p>
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-[#d7b56d]/15" />
        </div>
      </div>
    </section>
  );
}
