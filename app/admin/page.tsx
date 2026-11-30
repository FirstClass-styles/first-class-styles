"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AdminCalendar from "@/components/admin-calendar";

type GalleryItem = { id: string; title: string; alt_text: string; sort_order: number; is_featured: boolean; is_active: boolean; url: string };

type Appointment = {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  service: string;
  starts_at: string;
  ends_at: string;
  status: string;
  deposit_amount: number;
  deposit_status: string;
  customer_notes: string | null;
  created_at: string;
};

const galleryPhotos = [
  ["Straight & curls", "/gallery-straight-and-curls.jpg"],
  ["Twist style", "/gallery-twist-style.jpg"],
  ["Blonde waves", "/gallery-blonde-waves.jpg"],
  ["Curly style", "/gallery-curly-style.jpg"],
  ["Long layers", "/gallery-long-layers.jpg"],
] as const;

const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);
const dateTime = (value: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));

async function optimizeGalleryImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); return file; }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (!blob || blob.type !== "image/webp" || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp", lastModified: Date.now() });
  } catch {
    return file;
  }
}

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedGalleryIndex, setSelectedGalleryIndex] = useState<number | null>(null);
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [galleryLoaded, setGalleryLoaded] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const [galleryBusy, setGalleryBusy] = useState("");
  const visibleGallery = galleryLoaded ? galleryItems.filter((item) => item.is_active) : galleryPhotos.map(([title,url], index) => ({ id: "legacy-"+index, title, alt_text: title, sort_order: index*10, is_featured: false, is_active: true, url }));

  const loadGallery = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/gallery", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gallery manager is not ready.");
      setGalleryItems(data.items || []); setGalleryLoaded(true); setGalleryError("");
    } catch (e) { setGalleryError(e instanceof Error ? e.message : "Gallery manager is not ready."); }
  }, []);

  async function updateGallery(id: string, changes: Partial<Pick<GalleryItem, "title" | "alt_text" | "sort_order" | "is_featured" | "is_active">>) {
    setGalleryBusy(id); setGalleryError("");
    try {
      const response = await fetch("/api/admin/gallery", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...changes }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Gallery update failed.");
      await loadGallery(); setNotice("Gallery changes saved.");
    } catch (e) { setGalleryError(e instanceof Error ? e.message : "Gallery update failed."); }
    finally { setGalleryBusy(""); }
  }

  async function editGallery(item: GalleryItem) {
    const title = window.prompt("Edit photo title:", item.title);
    if (title === null) return;
    const altText = window.prompt("Edit image description for accessibility:", item.alt_text);
    if (altText === null) return;
    await updateGallery(item.id, { title, alt_text: altText });
  }

  async function uploadGallery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    const selectedFile = data.get("file");
    if (selectedFile instanceof File) { const optimizedFile = await optimizeGalleryImage(selectedFile); data.set("file", optimizedFile, optimizedFile.name); }
    setGalleryBusy("upload"); setGalleryError("");
    try {
      const response = await fetch("/api/admin/gallery", { method: "POST", body: data });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Photo upload failed.");
      form.reset(); await loadGallery(); setNotice("Photo uploaded to the salon gallery.");
    } catch (e) { setGalleryError(e instanceof Error ? e.message : "Photo upload failed."); }
    finally { setGalleryBusy(""); }
  }

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load appointments.");
      setAppointments(data.appointments || []);
      setHasMore(Boolean(data.hasMore));
      setNextOffset(Number(data.offset || 0) + (data.appointments || []).length);
      setSignedIn(true);
      void loadGallery();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load appointments.";
      setError(message);
      if (message.toLowerCase().includes("sign in")) setSignedIn(false);
    } finally { setLoading(false); }
  }, [loadGallery]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (selectedGalleryIndex === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setSelectedGalleryIndex(null);
      if (event.key === "ArrowRight") setSelectedGalleryIndex((current) => current === null ? null : (current + 1) % visibleGallery.length);
      if (event.key === "ArrowLeft") setSelectedGalleryIndex((current) => current === null ? null : (current - 1 + visibleGallery.length) % visibleGallery.length);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedGalleryIndex, visibleGallery.length]);



  async function loadOlderAppointments() {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const response = await fetch("/api/admin?offset=" + nextOffset, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load older appointments.");
      const existing = new Set(appointments.map((item) => item.id));
      const older = (data.appointments || []).filter((item: Appointment) => !existing.has(item.id));
      setAppointments((current) => [...current, ...older]);
      setHasMore(Boolean(data.hasMore));
      setNextOffset(Number(data.offset || nextOffset) + Math.min(Number(data.pageSize || 200), (data.appointments || []).length));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load older appointments.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy("login"); setError("");
    try {
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "login", password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Sign in failed.");
      setPassword(""); setSignedIn(true); setNotice("You are signed in."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed."); }
    finally { setBusy(""); }
  }

  async function act(id: string, action: string) {
    const labels: Record<string, string> = { verify_deposit: "Deposit verified and appointment confirmed.", reject_deposit: "Deposit marked as not verified.", cancel: "Appointment cancelled.", cancel_test: "Test appointment cancelled, marked as test, and customer email suppressed.", mark_test: "Cancelled appointment marked as a test record." };
    if (action === "cancel_test") {
      if (!window.confirm("TEST-ONLY ACTION: Cancel this fake appointment, mark it as a test record, release the time, and suppress customer email? Never use this for a real customer booking.")) return;
      const confirmation = window.prompt('To confirm this is a fake appointment, type TEST RECORD exactly:');
      if (confirmation !== "TEST RECORD") {
        setError("Test cancellation was not completed. The appointment was left unchanged.");
        return;
      }
    } else if (action === "cancel" && !window.confirm("Cancel this appointment and release the time? A verified $25 deposit remains non-refundable.")) return;
    if (action === "delete" && !window.confirm("Permanently delete this record? Use only for fake/test appointments. This cannot be undone.")) return;
    setBusy(id); setError(""); setNotice("");
    try {
      const response = action === "delete" ? await fetch("/api/admin?id=" + encodeURIComponent(id), { method: "DELETE" }) : await fetch("/api/admin", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Update failed.");
      const emailNote = data.email_notification === "sent"
        ? " Customer email sent."
        : data.email_notification === "failed"
          ? " Warning: the appointment was updated, but the customer email could not be sent. Please contact the customer directly."
          : data.email_notification === "not_applicable"
            ? " No customer email was sent because no email address was provided."
            : "";
      setNotice(action === "delete" ? "Test record permanently deleted." : labels[action] + emailNote); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Update failed."); }
    finally { setBusy(""); }
  }

  async function logout() {
    // Clear the local admin view immediately; the server cookie is cleared by the logout request.
    setSignedIn(false); setAppointments([]); setNotice("You have signed out locally.");
    try {
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
      if (!response.ok) setNotice("Signed out locally. Server session clearing could not be confirmed; close this tab if needed.");
    } catch {
      setNotice("Signed out locally. Server session clearing could not be confirmed; close this tab if needed.");
    }
  }

  const filtered = useMemo(() => appointments.filter((a) => {
    const matchesFilter = filter === "pending" ? a.deposit_status === "pending" && a.status !== "cancelled"
      : filter === "confirmed" ? a.status === "confirmed"
      : filter === "cancelled" ? a.status === "cancelled" : true;
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [a.customer_name, a.customer_phone, a.customer_email || "", a.service]
      .some((value) => value.toLowerCase().includes(term));
    return matchesFilter && matchesSearch;
  }), [appointments, filter, search]);

  const durations: Record<string, number> = { "Closure Sew-In": 270, "Loc Journey": 150, "Loc Refresh": 120, "Quick Weave": 150, "Signature Sew-In with Leave Out": 300, "Signature Shampoo & Blow Dry": 45, "Signature Silk Press": 120 };
  const durationLabel = (service: string) => { const minutes = durations[service] || 0; return minutes ? (minutes >= 60 ? (minutes % 60 ? Math.floor(minutes / 60) + " hr " + (minutes % 60) + " min" : minutes / 60 + " hr") : minutes + " min") : "Not set"; };
  const pendingCount = appointments.filter((a) => a.deposit_status === "pending" && a.status !== "cancelled").length;
  const confirmedCount = appointments.filter((a) => a.status === "confirmed").length;
  const cancelledCount = appointments.filter((a) => a.status === "cancelled").length;
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const appointmentDay = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const todayCount = appointments.filter((a) => a.status !== "cancelled" && appointmentDay(a.starts_at) === todayKey).length;
  const upcomingCount = appointments.filter((a) => a.status !== "cancelled" && new Date(a.starts_at).getTime() > Date.now()).length;
  const activeAppointments = appointments.filter((a) => a.status !== "cancelled");
  const uniqueClients = new Set(activeAppointments.map((a) => a.customer_phone.replace(/\D/g, ""))).size;
  const repeatClients = Array.from(activeAppointments.reduce((map, a) => {
    const key = a.customer_phone.replace(/\D/g, "");
    map.set(key, (map.get(key) || 0) + 1);
    return map;
  }, new Map<string, number>()).values()).filter((count) => count > 1).length;
  const pendingDepositTotal = appointments.filter((a) => a.status !== "cancelled" && a.deposit_status === "pending")
    .reduce((sum, a) => sum + (Number(a.deposit_amount) || 0), 0);
  const serviceCounts = activeAppointments.reduce((map, a) => {
    map.set(a.service, (map.get(a.service) || 0) + 1);
    return map;
  }, new Map<string, number>());
  const popularServices = Array.from(serviceCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const clientDirectory = Array.from(activeAppointments.reduce((map, appointment) => {
    const key = appointment.customer_phone.replace(/\D/g, "");
    const current = map.get(key) || { phone: appointment.customer_phone, name: appointment.customer_name, email: appointment.customer_email, visits: 0, latest: appointment.starts_at, services: new Set<string>() };
    current.visits += 1; current.services.add(appointment.service);
    if (new Date(appointment.starts_at).getTime() > new Date(current.latest).getTime()) { current.latest = appointment.starts_at; current.name = appointment.customer_name; current.email = appointment.customer_email; }
    map.set(key, current); return map;
  }, new Map<string, { phone: string; name: string; email: string | null; visits: number; latest: string; services: Set<string> }>()).values())
    .sort((a, b) => new Date(b.latest).getTime() - new Date(a.latest).getTime());



  return (
    <main className="salon-admin min-h-screen bg-[#080706] px-4 py-8 text-[#faf8f3] sm:px-6">
      <div className="mx-auto max-w-6xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#d7b56d]/25 pb-6">
          <div className="flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#d7b56d]/40 bg-[#d7b56d]/10 text-xl text-[#f5dc9d]">✦</div><div><p className="text-[10px] font-bold uppercase tracking-[.28em] text-[#d7b56d]">First Class Styles · Salon & Hair Spa</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Command Center</h1><p className="mt-1 text-xs text-[#aaa49a]">Private salon operations · Suitland, Maryland</p></div></div>
          {signedIn && <div className="flex w-full gap-2 sm:w-auto"><button onClick={() => void load()} className="min-h-11 flex-1 rounded-xl border border-[#d7b56d]/40 px-4 py-2 text-sm hover:bg-white/5 sm:flex-none">↻ Refresh</button><button onClick={() => void logout()} className="min-h-11 flex-1 rounded-xl bg-[#d7b56d] px-4 py-2 text-sm font-bold text-[#17110a] sm:flex-none">Sign out</button></div>}
        </header>
        {signedIn && <><section className="mb-5 overflow-hidden rounded-3xl border border-[#d7b56d]/30 bg-[radial-gradient(ellipse_at_top_right,_rgba(215,181,109,0.18),_transparent_55%),linear-gradient(135deg,#211c15,#100e0b)] p-5 sm:p-7"><div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center"><div><p className="text-xs font-semibold uppercase tracking-[.22em] text-[#d7b56d]">Your salon at a glance</p><h2 className="mt-2 text-2xl font-semibold sm:text-3xl">Welcome back, Kemariah</h2><p className="mt-2 max-w-xl text-sm text-[#c1b9ad]">Your workspace is ready. Review bookings, verify deposits, and keep the salon calendar in sync.</p><div className="mt-4 flex flex-wrap gap-2 text-xs"><span className="rounded-full border border-[#d7b56d]/30 bg-black/20 px-3 py-2 text-[#f5dc9d]">✦ Owner workspace</span><span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-[#c1b9ad]">Secure session active</span></div></div><div className="grid grid-cols-2 gap-2 sm:min-w-[230px]"><div className="rounded-2xl border border-white/10 bg-black/20 p-3"><p className="text-xs text-[#aaa49a]">Awaiting deposit</p><p className="mt-1 text-2xl font-semibold text-[#f5dc9d]">{pendingCount}</p></div><div className="rounded-2xl border border-white/10 bg-black/20 p-3"><p className="text-xs text-[#aaa49a]">Today</p><p className="mt-1 text-2xl font-semibold">{todayCount}</p></div></div></div></section><nav aria-label="Dashboard sections" className="mb-6 grid grid-cols-2 gap-2 rounded-2xl border border-[#d7b56d]/20 bg-[#17130f] p-2 sm:grid-cols-3 lg:grid-cols-6"><a href="#overview" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Overview</a><a href="#clients" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Clients</a><a href="#calendar" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Calendar & closures</a><a href="#appointments" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Bookings & deposits</a><a href="#gallery" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Gallery</a><a href="#settings" className="rounded-xl px-3 py-3 text-center text-sm text-[#f5dc9d] hover:bg-white/5">Salon profile</a></nav></>}

        {error && <div role="alert" className="mb-5 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-sm text-red-200">{error}</div>}
        {notice && <div role="status" className="mb-5 rounded-xl border border-[#d7b56d]/30 bg-[#d7b56d]/10 p-3 text-sm text-[#f5dc9d]">{notice}</div>}

        {!signedIn ? (
          <section className="mx-auto mt-12 max-w-md rounded-2xl border border-[#d7b56d]/30 bg-[#17130f] p-6 shadow-2xl">
            <h2 className="text-xl font-semibold">Admin sign in</h2><p className="mt-2 text-sm text-[#aaa49a]">This area is private. Sign in with the admin password configured by the salon owner.</p>
            <form onSubmit={signIn} className="mt-6 space-y-4">
              <label className="block text-sm font-medium" htmlFor="admin-password">Admin password</label>
              <input id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-[#d7b56d]/30 bg-[#080706] px-4 py-3 outline-none focus:border-[#d7b56d]" />
              <button disabled={busy === "login"} className="w-full rounded-xl bg-[#d7b56d] px-4 py-3 font-bold text-[#17110a] disabled:opacity-60">{busy === "login" ? "Signing in…" : "Sign in securely"}</button>
            </form>
            <a href="/" className="mt-5 inline-block text-sm text-[#d7b56d] hover:underline">← Return to salon website</a>
          </section>
        ) : (
          <>
            <section id="overview" aria-label="Appointment overview" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Total appointments</p><p className="mt-2 text-3xl font-semibold">{appointments.length}</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Today's appointments</p><p className="mt-2 text-3xl font-semibold">{todayCount}</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Upcoming appointments</p><p className="mt-2 text-3xl font-semibold">{upcomingCount}</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Deposits awaiting verification</p><p className="mt-2 text-3xl font-semibold text-[#f5dc9d]">{pendingCount}</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Confirmed appointments</p><p className="mt-2 text-3xl font-semibold">{confirmedCount}</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Cancelled appointments</p><p className="mt-2 text-3xl font-semibold">{cancelledCount}</p></div>
            </section>


            <section aria-label="Client and booking insights" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Active clients</p><p className="mt-2 text-2xl font-semibold">{uniqueClients}</p><p className="mt-1 text-xs text-[#aaa49a]">Based on distinct phone numbers</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Repeat clients</p><p className="mt-2 text-2xl font-semibold">{repeatClients}</p><p className="mt-1 text-xs text-[#aaa49a]">Clients with multiple active bookings in the records</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Deposits still due</p><p className="mt-2 text-2xl font-semibold text-[#f5dc9d]">{money(pendingDepositTotal)}</p><p className="mt-1 text-xs text-[#aaa49a]">Not collected revenue; awaiting verification</p></div>
              <div className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-5"><p className="text-sm text-[#aaa49a]">Most booked services</p><div className="mt-2 space-y-1">{popularServices.length ? popularServices.map(([name,count]) => <p key={name} className="flex justify-between gap-2 text-sm"><span className="truncate">{name}</span><strong>{count}</strong></p>) : <p className="text-sm text-[#aaa49a]">No booking data yet</p>}</div></div>
            </section>

            <section id="clients" aria-label="Client directory" className="mb-6 rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-4 sm:p-6">
              <div className="mb-4"><h2 className="text-xl font-semibold">Client directory</h2><p className="mt-1 text-sm text-[#aaa49a]">Private contact and visit overview, grouped by phone number. Based on the latest 200 appointment records currently loaded.</p></div>
              <div className="space-y-3">
                {clientDirectory.length ? clientDirectory.map((client) => <article key={client.phone.replace(/\D/g, "")} className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{client.name}</h3><p className="text-xs text-[#aaa49a]">{client.visits} active appointment{client.visits === 1 ? "" : "s"} in records</p></div><span className="text-xs text-[#d7b56d]">Last booking: {dateTime(client.latest)}</span></div>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm"><a className="text-[#f5dc9d] underline" href={"tel:" + client.phone}>{client.phone}</a>{client.email && <a className="text-[#f5dc9d] underline" href={"mailto:" + client.email}>{client.email}</a>}<span className="text-[#aaa49a]">Services: {Array.from(client.services).join(", ")}</span></div>
                </article>) : <p className="py-5 text-center text-sm text-[#aaa49a]">Client records will appear after bookings are received.</p>}
              </div>
            </section>
            <AdminCalendar />

            <section id="appointments" className="rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-4 sm:p-6">
              <div className="mb-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Appointments</h2><p className="mt-1 text-sm text-[#aaa49a]">{appointments.length} records loaded{hasMore ? " · more history available" : " · all records loaded"} · times shown in Maryland local time</p></div>
                  <select aria-label="Filter appointments" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-full rounded-xl border border-[#d7b56d]/30 bg-[#080706] px-3 py-3 text-sm sm:w-auto"><option value="all">All appointments</option><option value="pending">Deposit pending</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select>
                </div>
                <input type="search" aria-label="Search appointments" placeholder="Search customer, phone, email or service…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl border border-[#d7b56d]/30 bg-[#080706] px-4 py-3 text-sm text-[#faf8f3] placeholder:text-[#777168] outline-none focus:border-[#d7b56d]" />
                <p className="text-xs text-[#aaa49a]">{filtered.length} appointment{filtered.length === 1 ? "" : "s"} shown</p>
              </div>
              {loading ? <p className="py-10 text-center text-[#aaa49a]">Loading appointments…</p> : filtered.length === 0 ? <p className="py-10 text-center text-[#aaa49a]">No appointments match this search or filter.</p> : (
                <div className="space-y-4">
                  {filtered.map((a) => <article key={a.id} className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{a.customer_name}</h3><p className="text-sm text-[#d7b56d]">{a.service}</p></div><div className="flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-white/10 px-3 py-1">{a.status.replaceAll("_", " ")}</span><span className={"rounded-full px-3 py-1 " + (a.deposit_status === "verified" ? "bg-emerald-900/50 text-emerald-200" : a.deposit_status === "rejected" ? "bg-red-900/40 text-red-200" : "bg-amber-900/40 text-amber-100")}>Deposit: {a.deposit_status}</span></div></div>
                    <div className="mt-4 grid gap-2 text-sm text-[#ddd6ca] sm:grid-cols-2"><p><span className="text-[#aaa49a]">Date:</span> {dateTime(a.starts_at)}</p><p><span className="text-[#aaa49a]">Duration:</span> {durationLabel(a.service)}</p><p><span className="text-[#aaa49a]">Phone:</span> <a className="text-[#f5dc9d] underline" href={"tel:" + a.customer_phone}>{a.customer_phone}</a></p><p><span className="text-[#aaa49a]">Email:</span> {a.customer_email || "Not provided"}</p><p><span className="text-[#aaa49a]">Deposit:</span> {money(a.deposit_amount)} · {a.deposit_status}</p></div>
                    {a.customer_notes && <p className="mt-3 rounded-lg bg-white/5 p-3 text-sm text-[#aaa49a]"><span className="font-semibold text-[#ddd6ca]">Customer notes:</span> {a.customer_notes}</p>}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {a.customer_phone.replace(/\D/g, "").length >= 10 && <a
                        href={"https://wa.me/" + a.customer_phone.replace(/\D/g, "") + "?text=" + encodeURIComponent(a.status === "confirmed" && a.deposit_status === "verified"
                          ? "Hello " + a.customer_name + ", this is First Class Styles with a friendly reminder of your confirmed " + a.service + " appointment on " + dateTime(a.starts_at) + ". Your $25 deposit has been received. Please remember the remaining balance is due in cash at your appointment. Reply here if you need assistance."
                          : "Hello " + a.customer_name + ", this is First Class Styles. I am contacting you about your " + a.service + " appointment on " + dateTime(a.starts_at) + ". Current appointment status: " + a.status.replaceAll("_", " ") + ". Deposit status: " + a.deposit_status + ". Please reply if you have any questions.")}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-emerald-500/40 px-3 py-2 text-sm text-emerald-200"
                      >{a.status === "confirmed" && a.deposit_status === "verified" ? "Prepare WhatsApp appointment reminder" : "Message this customer on WhatsApp"}</a>}
                      {a.status === "pending_payment" && a.deposit_status === "pending" && <><button type="button" disabled={busy === a.id} aria-busy={busy === a.id} onClick={() => void act(a.id, "verify_deposit")} className="relative z-10 min-h-12 touch-manipulation pointer-events-auto select-none rounded-lg bg-[#d7b56d] px-4 py-3 text-sm font-bold text-[#17110a] disabled:cursor-wait disabled:opacity-50">Verify $25 deposit & confirm</button><button type="button" disabled={busy === a.id} aria-busy={busy === a.id} onClick={() => void act(a.id, "reject_deposit")} className="relative z-10 min-h-12 touch-manipulation pointer-events-auto select-none rounded-lg border border-amber-500/40 px-4 py-3 text-sm text-amber-200 disabled:cursor-wait disabled:opacity-50">Mark deposit not received</button></>}
                      {a.status !== "cancelled" && <><button disabled={busy === a.id} onClick={() => void act(a.id, "cancel")} className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-200 disabled:opacity-50">Cancel & release time</button><button disabled={busy === a.id} onClick={() => void act(a.id, "cancel_test")} className="rounded-lg border border-red-500/30 px-3 py-2 text-sm text-red-300 disabled:opacity-50">Cancel + mark as test (no email)</button></>}
                      {a.status === "cancelled" && !String(a.customer_notes || "").startsWith("[TEST RECORD]") && <button disabled={busy === a.id} onClick={() => void act(a.id, "mark_test")} className="rounded-lg border border-amber-500/30 px-3 py-2 text-sm text-amber-200 disabled:opacity-50">Mark as test record</button>}
                      {a.status === "cancelled" && String(a.customer_notes || "").startsWith("[TEST RECORD]") && <button disabled={busy === a.id} onClick={() => void act(a.id, "delete")} className="rounded-lg border border-red-500/30 px-3 py-2 text-sm text-red-300 disabled:opacity-50">Delete test record</button>}
                    </div>
                  </article>)}
                </div>
              )}
              {hasMore && <div className="mt-5 flex justify-center"><button type="button" onClick={() => void loadOlderAppointments()} disabled={loadingMore || loading} className="min-h-12 rounded-xl border border-[#d7b56d]/40 px-5 py-3 text-sm font-semibold text-[#f5dc9d] disabled:opacity-50">{loadingMore ? "Loading older appointments…" : "Load older appointments"}</button></div>}
            </section>

            <section id="gallery" aria-label="Salon gallery" className="mt-6 rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-xl font-semibold">Salon gallery</h2><p className="mt-1 text-sm text-[#aaa49a]">Upload and manage the photos shown on the public salon website.</p></div><span className="rounded-full border border-[#d7b56d]/30 px-3 py-1 text-xs text-[#f5dc9d]">{galleryItems.filter((item) => item.is_active).length} published · {galleryItems.filter((item) => !item.is_active).length} archived</span></div>
              <form onSubmit={uploadGallery} className="mb-5 grid gap-3 rounded-xl border border-[#d7b56d]/20 bg-[#0e0c0a] p-4 sm:grid-cols-2">
                <div className="sm:col-span-2"><h3 className="font-semibold text-[#f5dc9d]">Add a new salon photo</h3><p className="mt-1 text-xs text-[#aaa49a]">JPG, PNG or WebP · automatically resized to 1,920 px and compressed when supported (4 MB upload limit). Choose clear, client-approved salon work.</p></div>
                <label className="text-xs text-[#c1b9ad]">Photo title<input name="title" required maxLength={80} placeholder="e.g. Signature silk press" className="mt-1 w-full rounded-lg border border-[#d7b56d]/25 bg-[#080706] px-3 py-3 text-sm text-[#faf8f3]" /></label>
                <label className="text-xs text-[#c1b9ad]">Image description<input name="alt_text" required maxLength={180} placeholder="Describe the hairstyle for visitors" className="mt-1 w-full rounded-lg border border-[#d7b56d]/25 bg-[#080706] px-3 py-3 text-sm text-[#faf8f3]" /></label>
                <label className="text-xs text-[#c1b9ad] sm:col-span-2">Choose photo<input name="file" type="file" required accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full rounded-lg border border-[#d7b56d]/25 bg-[#080706] p-3 text-sm" /></label>
                <button disabled={galleryBusy === "upload"} className="min-h-11 rounded-lg bg-[#d7b56d] px-4 py-3 text-sm font-bold text-[#17110a] disabled:opacity-50 sm:col-span-2">{galleryBusy === "upload" ? "Uploading photo…" : "Upload photo"}</button>
              </form>
              {galleryError && <p role="alert" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-sm text-amber-200">{galleryError}</p>}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {(galleryLoaded ? galleryItems.filter((item) => item.is_active) : galleryPhotos.map(([title,url], index) => ({ id: "legacy-"+index, title, alt_text: title, sort_order: index*10, is_featured: false, is_active: true, url }))).map((item, index, visible) => <figure key={item.id} className="overflow-hidden rounded-xl border border-white/10 bg-[#0e0c0a]">
                  <button type="button" onClick={() => setSelectedGalleryIndex(index)} aria-label={"Open larger view of " + item.title} className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d7b56d]">
                    <img src={item.url} alt={item.alt_text} loading="lazy" className="aspect-[4/5] w-full object-cover transition-transform duration-300 hover:scale-[1.03]" />
                    <figcaption className="p-2 text-xs text-[#ddd6ca]">{item.title}{item.is_featured && <span className="ml-2 text-[#f5dc9d]">· Featured</span>}</figcaption>
                  </button>
                  {galleryItems.length > 0 && <div className="space-y-2 border-t border-white/10 p-2">
                    <button type="button" disabled={galleryBusy===item.id} onClick={() => void editGallery(item)} className="w-full rounded border border-white/10 px-2 py-2 text-xs">Edit title & description</button>
                    <div className="flex gap-1"><button type="button" disabled={galleryBusy===item.id || index===0} onClick={() => void updateGallery(item.id,{sort_order:Math.max(0,item.sort_order-15)})} className="flex-1 rounded border border-white/10 px-2 py-2 text-xs disabled:opacity-30">Move up</button><button type="button" disabled={galleryBusy===item.id || index===visible.length-1} onClick={() => void updateGallery(item.id,{sort_order:item.sort_order+15})} className="flex-1 rounded border border-white/10 px-2 py-2 text-xs disabled:opacity-30">Move down</button></div>
                    <button type="button" disabled={galleryBusy===item.id} onClick={() => void updateGallery(item.id,{is_featured:!item.is_featured})} className="w-full rounded border border-[#d7b56d]/30 px-2 py-2 text-xs text-[#f5dc9d] disabled:opacity-40">{item.is_featured ? "Remove featured cover" : "Set as featured cover"}</button>
                    <button type="button" disabled={galleryBusy===item.id} onClick={() => void updateGallery(item.id,{is_active:false})} className="w-full rounded border border-red-500/30 px-2 py-2 text-xs text-red-200 disabled:opacity-40">Archive photo</button>
                  </div>}
                </figure>)}
              </div>
              {galleryItems.some((item) => !item.is_active) && <div className="mt-5 rounded-xl border border-white/10 p-3"><h3 className="mb-2 text-sm font-semibold">Archived photos</h3><div className="space-y-2">{galleryItems.filter((item) => !item.is_active).map((item) => <div key={item.id} className="flex items-center justify-between gap-3 text-sm"><span className="truncate">{item.title}</span><button type="button" disabled={galleryBusy===item.id} onClick={() => void updateGallery(item.id,{is_active:true,is_featured:false})} className="rounded border border-[#d7b56d]/30 px-3 py-2 text-xs text-[#f5dc9d]">Restore</button></div>)}</div></div>}
              <p className="mt-3 text-xs text-[#aaa49a]">Changes publish to the public gallery after the gallery database migration is installed. Photos are archived rather than permanently deleted.</p>
              {selectedGalleryIndex !== null && <div role="dialog" aria-modal="true" aria-label="Salon gallery image viewer" onClick={() => setSelectedGalleryIndex(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 sm:p-6">
                <button type="button" aria-label="Close gallery viewer" onClick={() => setSelectedGalleryIndex(null)} className="absolute right-4 top-4 z-10 rounded-full border border-[#d7b56d]/50 bg-[#17130f] px-4 py-3 text-sm text-[#f5dc9d]">✕ Close</button>
                <button type="button" aria-label="Previous gallery photo" onClick={(event) => { event.stopPropagation(); setSelectedGalleryIndex((current) => current === null ? null : (current - 1 + visibleGallery.length) % visibleGallery.length); }} className="absolute left-3 z-10 rounded-full border border-[#d7b56d]/50 bg-[#17130f]/90 px-4 py-3 text-xl text-[#f5dc9d] sm:left-6">‹</button>
                <div onClick={(event) => event.stopPropagation()} className="flex max-h-[88vh] max-w-5xl flex-col items-center">
                  <img src={(visibleGallery[selectedGalleryIndex] || {url:"",title:"",alt_text:""}).url} alt={(visibleGallery[selectedGalleryIndex] || {title:"",alt_text:""}).alt_text + " enlarged"} className="max-h-[78vh] max-w-full rounded-xl object-contain" />
                  <p className="mt-3 text-sm text-[#f5dc9d]">{(visibleGallery[selectedGalleryIndex] || {title:""}).title} · {selectedGalleryIndex + 1} of {visibleGallery.length}</p>
                </div>
                <button type="button" aria-label="Next gallery photo" onClick={(event) => { event.stopPropagation(); setSelectedGalleryIndex((current) => current === null ? null : (current + 1) % visibleGallery.length); }} className="absolute right-3 z-10 rounded-full border border-[#d7b56d]/50 bg-[#17130f]/90 px-4 py-3 text-xl text-[#f5dc9d] sm:right-6">›</button>
              </div>}
            </section>

            <section id="settings" aria-label="Salon profile and policies" className="mt-6 rounded-2xl border border-[#d7b56d]/25 bg-[#17130f] p-4 sm:p-6">
              <div className="mb-4"><h2 className="text-xl font-semibold">Salon profile & booking policies</h2><p className="mt-1 text-sm text-[#aaa49a]">Current public business information and operating rules.</p></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4"><p className="text-xs uppercase tracking-wider text-[#d7b56d]">Business</p><p className="mt-2 font-semibold">First Class Styles - Salon & Hair Spa</p><p className="mt-1 text-sm text-[#c1b9ad]">3813 Old Silver Hill Rd, Suitland, MD 20746</p><a className="mt-2 inline-block text-sm text-[#f5dc9d] underline" href="tel:+12403701128">+1 (240) 370-1128</a><p className="mt-1 text-sm text-[#c1b9ad]">firstclass.styles1@gmail.com</p></div>
                <div className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4"><p className="text-xs uppercase tracking-wider text-[#d7b56d]">Opening hours</p><p className="mt-2 text-sm text-[#ddd6ca]">Saturday–Tuesday · 9:00 AM–4:00 PM</p><p className="mt-1 text-sm text-[#aaa49a]">Wednesday–Friday · Closed</p></div>
                <div className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4"><p className="text-xs uppercase tracking-wider text-[#d7b56d]">Booking rules</p><p className="mt-2 text-sm text-[#ddd6ca]">At least 24 hours’ notice</p><p className="mt-1 text-sm text-[#aaa49a]">Maximum 4 active appointments per day</p></div>
                <div className="rounded-xl border border-white/10 bg-[#0e0c0a] p-4"><p className="text-xs uppercase tracking-wider text-[#d7b56d]">Deposit policy</p><p className="mt-2 text-sm text-[#ddd6ca]">$25 non-refundable deposit</p><p className="mt-1 text-sm text-[#aaa49a]">Manually verify receipt before confirming. Remaining balance is paid in cash.</p></div>
              </div>
              <p className="mt-3 text-xs text-[#aaa49a]">This panel is read-only. Business profile and policy editing are not connected to a settings API.</p>
            </section>
          </>
        )}
        <p className="mt-8 text-center text-xs text-[#777168]">Keep your admin password private. Deposit verification should only be marked complete after you confirm receipt.</p>
      </div>
    </main>
  );
}
