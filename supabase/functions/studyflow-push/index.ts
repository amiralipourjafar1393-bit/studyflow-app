import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const allowedOrigins = new Set([
  "https://amiralipourjafar1393-bit.github.io",
  "http://localhost:4173",
  "http://127.0.0.1:4173"
]);

function json(status: number, body: Record<string, unknown>, origin = "") {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function fail(status: number, message: string, origin = "") {
  return json(status, { error: message }, origin);
}

function getDefaultKey(envName: string, legacyName: string) {
  const raw = Deno.env.get(envName);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.default) return parsed.default;
      const values = Object.values(parsed);
      if (values.length) return String(values[0]);
    } catch {
      return raw;
    }
  }
  return Deno.env.get(legacyName) || "";
}

function constantTimeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isText(value: unknown, maxLength: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function validISODate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function localTehranDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day;
}

function addDays(dateString: string, amount: number) {
  const d = new Date(dateString + "T12:00:00.000Z");
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
}

function configureVapid() {
  const publicKey = Deno.env.get("STUDYFLOW_VAPID_PUBLIC_KEY") || "";
  const privateKey = Deno.env.get("STUDYFLOW_VAPID_PRIVATE_KEY") || "";
  const subject = Deno.env.get("STUDYFLOW_VAPID_SUBJECT") || "";
  if (!publicKey || !privateKey || !/^mailto:.+@.+\..+$/i.test(subject)) {
    throw new Error("تنظیم کلیدهای امن Web Push در Supabase کامل نیست.");
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

function makeAdmin() {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = getDefaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("تنظیمات امن Supabase کامل نیست.");
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}

async function authenticatedUser(req: Request) {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const publishableKey = getDefaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization") || "";
  if (!url || !publishableKey || !authorization.startsWith("Bearer ")) return null;
  const response = await fetch(url.replace(/\/+$/, "") + "/auth/v1/user", {
    headers: { apikey: publishableKey, Authorization: authorization }
  });
  const user = await response.json().catch(() => ({}));
  if (!response.ok || !user?.id || !user?.email || !user?.email_confirmed_at) return null;
  return user as { id: string; email: string };
}

type CleanExam = {
  user_id: string;
  local_exam_id: string;
  exam_date: string;
  subject: string;
  topic: string;
  remind_days_before: number;
  is_active: boolean;
  notification_sent_at: string | null;
};

async function storeSubscription(admin: ReturnType<typeof makeAdmin>, userId: string, body: any, req: Request) {
  const sub = body?.subscription;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!isText(endpoint, 3000) || !isText(p256dh, 300) || !isText(auth, 200)) {
    throw new Error("اطلاعات اشتراک اعلان کامل یا معتبر نیست.");
  }
  let parsed: URL;
  try { parsed = new URL(endpoint); } catch { throw new Error("نشانی سرویس اعلان معتبر نیست."); }
  if (parsed.protocol !== "https:") throw new Error("نشانی اشتراک اعلان باید امن باشد.");
  const result = await admin.from("studyflow_push_subscriptions").upsert({
    user_id: userId,
    endpoint,
    p256dh,
    auth,
    user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
    last_seen_at: new Date().toISOString()
  }, { onConflict: "endpoint" });
  if (result.error) throw new Error("ذخیره اشتراک اعلان ناموفق بود: " + result.error.message);
  return { saved: true };
}

async function syncExams(admin: ReturnType<typeof makeAdmin>, userId: string, rawExams: unknown) {
  if (!Array.isArray(rawExams) || rawExams.length > 100) {
    throw new Error("فهرست امتحان‌ها معتبر نیست یا بیش از حد مجاز است.");
  }
  const current = await admin.from("studyflow_exam_reminders")
    .select("local_exam_id,exam_date,subject,topic,remind_days_before,notification_sent_at")
    .eq("user_id", userId);
  if (current.error) throw new Error("خواندن یادآوری‌های قبلی ناموفق بود.");
  const oldById = new Map((current.data || []).map((x: any) => [x.local_exam_id, x]));
  const cleaned: CleanExam[] = [];
  for (const item of rawExams) {
    const id = String(item?.id || "");
    const date = item?.date;
    const subject = String(item?.subject || "").trim();
    const topic = String(item?.topic || "امتحان").trim();
    const lead = Number(item?.remindDaysBefore);
    if (!isText(id, 100) || !validISODate(date) || !isText(subject, 120) ||
        topic.length > 160 || ![3, 4].includes(lead)) {
      throw new Error("یکی از امتحان‌ها تاریخ، نام یا زمان یادآوری معتبر ندارد.");
    }
    const old = oldById.get(id) as any;
    const unchanged = !!old && old.exam_date === date && old.subject === subject &&
      old.topic === topic && Number(old.remind_days_before) === lead;
    cleaned.push({
      user_id: userId,
      local_exam_id: id,
      exam_date: date,
      subject,
      topic,
      remind_days_before: lead,
      is_active: true,
      notification_sent_at: unchanged ? old.notification_sent_at : null
    });
  }

  const deactivate = await admin.from("studyflow_exam_reminders")
    .update({ is_active: false })
    .eq("user_id", userId);
  if (deactivate.error) throw new Error("به‌روزرسانی فهرست امتحان‌ها ناموفق بود.");
  if (cleaned.length) {
    const upsert = await admin.from("studyflow_exam_reminders")
      .upsert(cleaned, { onConflict: "user_id,local_exam_id" });
    if (upsert.error) throw new Error("ذخیره برنامه امتحان‌ها ناموفق بود: " + upsert.error.message);
  }
  return { synced: cleaned.length };
}

async function removeSubscription(admin: ReturnType<typeof makeAdmin>, userId: string, endpoint: unknown) {
  if (!isText(endpoint, 3000)) throw new Error("نشانی اشتراک معتبر نیست.");
  const result = await admin.from("studyflow_push_subscriptions")
    .delete().eq("user_id", userId).eq("endpoint", endpoint);
  if (result.error) throw new Error("حذف اشتراک اعلان ناموفق بود.");
  return { removed: true };
}

async function pushToUser(admin: ReturnType<typeof makeAdmin>, userId: string, payload: Record<string, unknown>) {
  const result = await admin.from("studyflow_push_subscriptions")
    .select("endpoint,p256dh,auth").eq("user_id", userId);
  if (result.error) throw new Error("خواندن دستگاه‌های ثبت‌شده ناموفق بود.");
  const subscriptions = result.data || [];
  let delivered = 0;
  let expired = 0;
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth }
      }, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
      delivered++;
    } catch (error) {
      const status = Number((error as any)?.statusCode || 0);
      if (status === 404 || status === 410) {
        await admin.from("studyflow_push_subscriptions").delete().eq("endpoint", sub.endpoint);
        expired++;
      } else {
        console.error("StudyFlow push delivery failed:", status, String((error as any)?.message || error));
      }
    }
  }
  return { delivered, expired, total: subscriptions.length };
}

async function dispatchDueReminders(admin: ReturnType<typeof makeAdmin>) {
  configureVapid();
  const today = localTehranDate();
  const dueDates = [addDays(today, 3), addDays(today, 4)];
  const result = await admin.from("studyflow_exam_reminders")
    .select("id,user_id,local_exam_id,exam_date,subject,remind_days_before,notification_sent_at")
    .eq("is_active", true)
    .is("notification_sent_at", null)
    .in("exam_date", dueDates);
  if (result.error) throw new Error("خواندن امتحان‌های نزدیک ناموفق بود.");

  let sent = 0;
  let skipped = 0;
  for (const exam of (result.data || [])) {
    const lead = Number(exam.remind_days_before);
    if (![3, 4].includes(lead) || addDays(today, lead) !== exam.exam_date) {
      skipped++;
      continue;
    }
    const payload = {
      title: "وقت آماده‌شدن برای امتحان است",
      body: "امتحان " + exam.subject + "، " + lead + " روز دیگر برگزار می‌شود. از همین امروز برای امتحان پیش‌رو آماده شو.",
      url: "./index.html",
      tag: "studyflow-exam-" + exam.local_exam_id
    };
    const outcome = await pushToUser(admin, exam.user_id, payload);
    if (outcome.delivered > 0) {
      const update = await admin.from("studyflow_exam_reminders")
        .update({ notification_sent_at: new Date().toISOString() })
        .eq("id", exam.id).is("notification_sent_at", null);
      if (update.error) throw new Error("ثبت وضعیت ارسال یادآوری ناموفق بود.");
      sent++;
    } else {
      skipped++;
    }
  }
  return { checked: (result.data || []).length, sent, skipped, timezone: "Asia/Tehran", date: today };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { status: 200, headers: {
      "Access-Control-Allow-Origin": origin || "https://amiralipourjafar1393-bit.github.io",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin"
    }});
  }
  if (req.method !== "POST") return fail(405, "روش درخواست پشتیبانی نمی‌شود.", origin);
  if (origin && !allowedOrigins.has(origin)) return fail(403, "این مبدأ اجازه استفاده از سرویس را ندارد.", origin);

  try {
    const raw = await req.text();
    if (raw.length > 100000) return fail(413, "حجم درخواست بیش از حد مجاز است.", origin);
    const body = JSON.parse(raw || "{}");
    const admin = makeAdmin();

    if (body.action === "dispatch") {
      const expected = Deno.env.get("STUDYFLOW_PUSH_CRON_SECRET") || "";
      const supplied = req.headers.get("x-studyflow-cron-secret") || "";
      if (!constantTimeEqual(expected, supplied)) return fail(401, "مجوز اجرای زمان‌بندی معتبر نیست.", origin);
      return json(200, await dispatchDueReminders(admin), origin);
    }

    const user = await authenticatedUser(req);
    if (!user) return fail(401, "برای فعال‌سازی اعلان‌ها ابتدا با ایمیل وارد حساب درس‌یار شو.", origin);

    if (body.action === "subscribe") {
      return json(200, await storeSubscription(admin, user.id, body, req), origin);
    }
    if (body.action === "sync_exams") {
      return json(200, await syncExams(admin, user.id, body.exams), origin);
    }
    if (body.action === "unsubscribe") {
      return json(200, await removeSubscription(admin, user.id, body.endpoint), origin);
    }
    if (body.action === "test") {
      configureVapid();
      const outcome = await pushToUser(admin, user.id, {
        title: "اعلان‌های درس‌یار فعال شدند",
        body: "آزمایش اعلان با موفقیت انجام شد. یادآوری امتحان‌ها در زمان تنظیم‌شده ارسال می‌شود.",
        url: "./index.html",
        tag: "studyflow-push-test"
      });
      if (!outcome.delivered) return fail(503, "هنوز دستگاه ثبت‌شده‌ای برای دریافت اعلان پیدا نشد.", origin);
      return json(200, { delivered: outcome.delivered }, origin);
    }
    return fail(400, "نوع درخواست اعلان معتبر نیست.", origin);
  } catch (error) {
    console.error("StudyFlow push request failed:", (error as any)?.message || error);
    return fail(502, (error as any)?.message || "ارسال اعلان ناموفق بود.", origin);
  }
});
