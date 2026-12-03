import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const api = readFileSync(new URL("../app/api/admin/gallery/route.ts", import.meta.url), "utf8");
const publicApi = readFileSync(new URL("../app/api/gallery/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261130_salon_gallery_manager.sql", import.meta.url), "utf8");
const adminPage = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
const publicPage = readFileSync(new URL("../archive/launch-homepage.html", import.meta.url), "utf8");

test("gallery upload requires same-origin and an authenticated admin session", () => {
  assert.match(api, /export async function POST\(request: NextRequest\)[\s\S]*?if \(!sameOrigin\(request\)\)/);
  assert.match(api, /if \(!validAdminSession\(request\)\)/);
});

test("gallery uploads are bounded and validate actual JPEG, PNG, or WebP signatures", () => {
  assert.match(api, /MAX_BYTES = 4 \* 1024 \* 1024/);
  assert.match(api, /MAX_BYTES \+ 128 \* 1024/);
  assert.match(api, /readBoundedFormData\(request, MAX_BYTES \+ 128 \* 1024\)/);
  assert.match(api, /total > maxBytes/);
  assert.match(api, /BODY_TOO_LARGE/);
  assert.match(api, /imageType\(bytes\)/);
  assert.match(api, /image\/jpeg/);
  assert.match(api, /image\/png/);
  assert.match(api, /image\/webp/);
  assert.match(api, /SVG and other formats are not accepted/);
});

test("gallery writes use server credentials and clean up an uploaded object if metadata fails", () => {
  assert.match(api, /Authorization: "Bearer " \+ SERVICE_KEY/);
  assert.match(api, /randomUUID\(\)/);
  assert.match(api, /await storageDelete\(path\)/);
  assert.doesNotMatch(api, /export async function DELETE/);
});

test("gallery metadata updates are authenticated, bounded, and field allow-listed", () => {
  assert.match(api, /export async function PATCH\(request: NextRequest\)[\s\S]*?if \(!sameOrigin\(request\)\)/);
  assert.match(api, /if \(!validAdminSession\(request\)\)/);
  assert.match(api, /Buffer\.byteLength\(raw, "utf8"\) > 2048/);
  assert.match(api, /update\.sort_order = body\.sort_order/);
  assert.match(api, /update\.is_featured = body\.is_featured/);
  assert.match(api, /rpc\/set_salon_gallery_featured/);
  assert.match(migration, /create or replace function public\.set_salon_gallery_featured/);
  assert.match(migration, /grant execute on function public\.set_salon_gallery_featured\(uuid\) to service_role/);
  assert.match(api, /update\.is_active = body\.is_active/);
});

test("owner gallery API requires a session and includes archived items for restore", () => {
  assert.match(api, /export async function GET\(request: NextRequest\)[\s\S]*?if \(!validAdminSession\(request\)\)/);
  assert.doesNotMatch(api, /is_active: "eq\.true"/);
  assert.match(api, /is_active\.desc/);
  assert.match(api, /Cache-Control/);
});

test("public gallery endpoint independently returns active items only", () => {
  assert.match(publicApi, /export async function GET\(\)/);
  assert.match(publicApi, /is_active: "eq\.true"/);
  assert.match(publicApi, /Cache-Control/);
});

test("gallery migration restricts database writes and public storage access to reads", () => {
  assert.match(migration, /alter table public\.salon_gallery_items enable row level security/);
  assert.match(migration, /revoke all on public\.salon_gallery_items from anon, authenticated/);
  assert.match(migration, /grant select on public\.salon_gallery_items to anon, authenticated/);
  assert.match(migration, /using \(is_active = true\)/);
  assert.match(migration, /grant all on public\.salon_gallery_items to service_role/);
  assert.match(migration, /for select\s+to anon, authenticated/);
  assert.doesNotMatch(migration, /for insert\s+to anon|for update\s+to anon|for delete\s+to anon/i);
});

test("owner gallery manager includes upload, editing, ordering, featured cover, archive, and restore", () => {
  assert.match(adminPage, /onSubmit=\{uploadGallery\}/);
  assert.match(adminPage, /onClick=\{\(\) => void editGallery\(item\)\}/);
  assert.match(adminPage, /createImageBitmap\(file/);
  assert.match(adminPage, /canvas\.toBlob\(resolve, "image\/webp", 0\.82\)/);
  assert.match(adminPage, /Move up/);
  assert.match(adminPage, /Move down/);
  assert.match(adminPage, /Set as featured cover/);
  assert.match(adminPage, /Archive photo/);
  assert.match(adminPage, /Restore/);
  assert.match(adminPage, /updateGallery\(item\.id,\{is_active:true,is_featured:false\}\)/);
  assert.match(adminPage, /galleryLoaded \? galleryItems\.filter\(\(item\) => item\.is_active\)/);
  assert.match(adminPage, /setGalleryItems\(data\.items \|\| \[\]\); setGalleryLoaded\(true\)/);
});

test("public website fetches managed gallery but retains static portfolio fallback", () => {
  assert.match(publicPage, /fetch\('\/api\/gallery'/);
  assert.match(publicPage, /Keep the built-in portfolio visible/);
  assert.ok(publicPage.includes("if(Array.isArray(data.items)&&data.items.length>0){"));
  assert.match(publicPage, /gallery\.replaceChildren\(\)/);
});
