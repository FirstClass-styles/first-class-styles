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