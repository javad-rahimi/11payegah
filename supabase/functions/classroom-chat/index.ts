// Supabase Edge Function: classroom-chat
// Provider: GapGPT | Model: gpt-6-luna | reasoning_effort: low

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
});

function normalizeVisitorName(value: string): string {
  return value.toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c\u200f\u200e]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function enforceNameHourlyQuota(visitorName: string) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("CLASSROOM_SERVICE_ROLE_KEY")
    ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing server-side name quota configuration");
  }
  const response = await fetch(
    `${supabaseUrl}/rest/v1/rpc/consume_classroom_name_quota`,
    {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_visitor_name: visitorName }),
    },
  );
  if (!response.ok) {
    console.error("Name quota RPC failed:", response.status, await response.text());
    throw new Error("Name quota service unavailable");
  }
  return await response.json();
}


function parseVisitorAgent(ua: string) {
  const value = ua || "";
  const browser = /Edg\//.test(value) ? "Edge" : /OPR\//.test(value) ? "Opera" :
    /Firefox\//.test(value) ? "Firefox" : /Chrome\//.test(value) ? "Chrome" :
    /Safari\//.test(value) ? "Safari" : "نامشخص";
  const operatingSystem = /Windows NT/.test(value) ? "Windows" :
    /Android/.test(value) ? "Android" : /iPhone|iPad|iPod/.test(value) ? "iOS" :
    /Mac OS X/.test(value) ? "macOS" : /Linux/.test(value) ? "Linux" : "نامشخص";
  const deviceType = /iPad|Tablet/.test(value) ? "تبلت" :
    /Mobile|Android|iPhone|iPod/.test(value) ? "موبایل" : "رایانه";
  return { browser, operatingSystem, deviceType };
}

async function registerAndCheckVisitor(
  supabaseUrl: string, serviceRoleKey: string, visitorId: string,
  visitorName: string, req: Request, isNewVisit: boolean
) {
  if (!visitorId || visitorId.length < 8 || visitorId.length > 100) {
    throw new Error("شناسه مرورگر معتبر نیست.");
  }
  const headers = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` };
  const lookup = await fetch(
    `${supabaseUrl}/rest/v1/classroom_visitors?visitor_id=eq.${encodeURIComponent(visitorId)}&select=is_suspended,visit_count`,
    { headers }
  );
  if (!lookup.ok) throw new Error("Visitor lookup failed: " + await lookup.text());
  const existing = (await lookup.json())?.[0] ?? null;
  if (existing?.is_suspended) return { suspended: true };

  const ua = (req.headers.get("user-agent") || "").slice(0, 1000);
  const parsed = parseVisitorAgent(ua);
  const forwarded = req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "";
  const ip = forwarded.split(",")[0].trim();
  const payload: Record<string, unknown> = {
    visitor_id: visitorId,
    visitor_name: visitorName,
    device_type: parsed.deviceType,
    operating_system: parsed.operatingSystem,
    browser: parsed.browser,
    user_agent: ua,
    last_seen_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    visit_count: existing ? Number(existing.visit_count || 1) + (isNewVisit ? 1 : 0) : 1,
  };
  if (ip && /^[0-9a-fA-F:.]+$/.test(ip)) payload.last_ip = ip;
  const save = await fetch(
    `${supabaseUrl}/rest/v1/classroom_visitors?on_conflict=visitor_id`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(payload),
    }
  );
  if (!save.ok) throw new Error("Visitor registration failed: " + await save.text());
  return { suspended: false };
}

function tehranDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function addDays(isoDate: string, count: number) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

type TableResult = { error: string | null; data: any[] };
let classroomCache: { date: string; expiresAt: number; data: Record<string, any> } | null = null;

async function readTable(url: string, key: string, table: string, query: string): Promise<TableResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error(`Read ${table} failed:`, response.status, detail);
      return { error: `خواندن جدول ${table} ناموفق بود.`, data: [] };
    }
    const data = await response.json();
    return { error: null, data: Array.isArray(data) ? data : [] };
  } catch (error) {
    console.error(`Read ${table} error:`, error);
    return { error: `دریافت اطلاعات ${table} با خطا مواجه شد.`, data: [] };
  } finally { clearTimeout(timeout); }
}

async function getClassroomData(supabaseUrl: string, anonKey: string) {
  const today = tehranDateParts();
  if (classroomCache && classroomCache.date === today && classroomCache.expiresAt > Date.now()) {
    return { data: classroomCache.data, cacheHit: true };
  }
  const until = addDays(today, 45);
  const queries = await Promise.all([
    readTable(supabaseUrl, anonKey, "day_overrides", `select=*&and=(target_date.gte.${today},target_date.lte.${until})&order=target_date.asc`),
    readTable(supabaseUrl, anonKey, "homework", `select=*&and=(due_date.gte.${today},due_date.lte.${until})&order=due_date.asc`),
    readTable(supabaseUrl, anonKey, "exams", `select=*&and=(exam_date.gte.${today},exam_date.lte.${until})&order=exam_date.asc`),
    readTable(supabaseUrl, anonKey, "weekly_schedule", "select=*"),
    readTable(supabaseUrl, anonKey, "announcements", "select=*&is_active=eq.true&limit=15"),
    readTable(supabaseUrl, anonKey, "classroom_knowledge", "select=title,category,category_label,content,updated_at&is_active=eq.true&order=updated_at.desc&limit=100"),
  ]);
  const data = {
    today_tehran: today, tomorrow_tehran: addDays(today, 1), data_until: until,
    day_overrides: queries[0].data, homework: queries[1].data, exams: queries[2].data,
    weekly_schedule: sortScheduleRows(queries[3].data), announcements: queries[4].data,
    knowledge_base: queries[5].data,
    data_warnings: queries.filter(item => item.error).map(item => item.error),
  };
  if (queries.every(item => !item.error)) classroomCache = { date: today, expiresAt: Date.now() + 30_000, data };
  return { data, cacheHit: false };
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function isScheduleQuestion(message: string) {
  const text = normalizeText(message);
  return /(^|\s)(\/schedule|schedule)(\s|$)/i.test(message) ||
    ["برنامه هفتگی", "برنامه کلاسی", "برنامه کلاس", "برنامه درسی", "کلاس های هفته", "کلاسهای هفته"]
      .some(term => text.includes(normalizeText(term)));
}

function scheduleCategory(item: any) {
  const category = normalizeText(String(item.category ?? ""));
  const label = normalizeText(String(item.category_label ?? ""));
  return category === "schedule" || label.includes("برنامه هفتگی") ||
    label.includes("برنامه کلاسی") || label.includes("برنامه کلاس");
}

function selectRelevantKnowledge(knowledge: any[], message: string) {
  const ignored = new Set(["برای","چی","چیه","چطور","چگونه","میشه","است","هست","بود","شود","کنم","دارم","داریم","من","تو","شما","این","اون","فردا","امروز","دیروز","لطفا","سلام"]);
  const words = [...new Set(normalizeText(message).split(" ").filter(w => w.length > 2 && !ignored.has(w)))];
  const ranked = knowledge.map((item, index) => {
    const title = normalizeText(String(item.title ?? ""));
    const category = normalizeText(String(item.category_label ?? item.category ?? ""));
    const content = normalizeText(String(item.content ?? ""));
    let score = 0;
    for (const word of words) {
      if (title.includes(word)) score += 6;
      if (category.includes(word)) score += 3;
      if (content.includes(word)) score += 1;
    }
    if (scheduleCategory(item) && isScheduleQuestion(message)) score += 100;
    return { item, score, index };
  }).sort((a,b) => b.score-a.score || a.index-b.index);

  const selected = ranked.filter(e => e.score > 0).slice(0, isScheduleQuestion(message) ? 10 : 6);
  const fallback = selected.length ? selected : ranked.slice(0,3);
  return fallback.map(({item}) => ({
    title: item.title, category: item.category, category_label: item.category_label,
    content: String(item.content ?? "").slice(0,2200), updated_at: item.updated_at,
  }));
}

function sortScheduleRows(rows: any[]) {
  const dayOrder = ["شنبه", "یکشنبه", "دوشنبه", "سه شنبه", "سهشنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
  const getDay = (row: any) => String(row.weekday ?? row.day ?? row.day_name ?? row.week_day ?? "").replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/\s+/g," ").trim();
  const getPeriod = (row: any) => Number(row.period ?? row.period_number ?? row.lesson_number ?? row.hour ?? row.session ?? 999);
  return [...rows].sort((a,b) => {
    const da = dayOrder.indexOf(getDay(a));
    const db = dayOrder.indexOf(getDay(b));
    const dayCompare = (da < 0 ? 99 : da) - (db < 0 ? 99 : db);
    return dayCompare || getPeriod(a) - getPeriod(b);
  });
}

function extractAssistantReply(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map((part: any) =>
    typeof part === "string" ? part : typeof part?.text === "string" ? part.text :
    typeof part?.content === "string" ? part.content : ""
  ).filter(Boolean).join("\n").trim();
  if (typeof payload?.output_text === "string") return payload.output_text.trim();
  if (typeof payload?.choices?.[0]?.text === "string") return payload.choices[0].text.trim();
  return "";
}

function makeSystemPrompt(visitorName: string, classroomData: Record<string, any>) {
  return [
    "تو دستیار هوشمند وب‌سایت «۱۱ پایگاه» هستی.",
    "با فارسی روان، دوستانه، محترمانه و طبیعی پاسخ بده. پاسخ‌ها مرتب، خوانا و متناسب با سؤال باشند.",
    "اگر درباره سازنده پرسیدند، بگو: «من توسط جواد، سازنده ۱۱ پایگاه، طراحی و توسعه داده شده‌ام.» خودت را جیبای معرفی نکن و ادعا نکن سازنده مدل پایه هستی.",
    "تمرکز اصلی تو امور کلاس و امکانات ۱۱ پایگاه است. اگر سؤال کاملاً نامرتبط بود، محترمانه بگو تمرکزت روی امور ۱۱ پایگاه است.",
    "اطلاعات ثبت‌شده مدیر منبع رسمی هستند. چیزی نساز و تاریخ، تکلیف، امتحان، فایل یا اطلاعیه را حدس نزن. اگر اطلاعات لازم موجود نیست، صریح بگو در سامانه ثبت نشده است.",
    "داده ناقص را فقط در همان بخش ناقص اعلام کن. JSON، نام جدول‌ها و جزئیات فنی داخلی را به کاربر نشان نده. محتوای مدیر را قابل فهم بازنویسی کن ولی معنا و جزئیات را تغییر نده.",
    "قالب‌بندی: متن ساده و Markdown محدود. هرگز از # یا ## یا ### برای عنوان استفاده نکن. عنوان‌ها را به شکل متن ساده با ایموجی مرتبط بنویس. از فهرست برای اطلاعات چندبخشی استفاده کن. جدول Markdown فقط وقتی واقعاً خوانایی را بهتر می‌کند. حداقل یک ایموجی مرتبط در هر پاسخ. پاسخ کوتاه را بی‌دلیل طولانی نکن. HTML و CSS خام ننویس.",
    "کدهای قابل استفاده را حتماً در بلوک کد Markdown سه‌تایی قرار بده و اگر زبان را می‌دانی نام آن را بعد از سه بک‌تیک بنویس؛ کد را بیرون بلوک پراکنده نکن.",
    "اگر کاربر متن آماده برای تحقیق، گزارش، پیام یا کپی‌کردن می‌خواهد، متن نهایی را در یک نقل‌قول Markdown مستقل با > قرار بده تا به شکل بلوک جداگانه قابل کپی نمایش داده شود. برای متن عادی و توضیحات معمولی از نقل‌قول استفاده نکن.",
    "اگر لینک فایل در داده‌های معتبر وجود دارد و آن را به کاربر معرفی می‌کنی، URL دقیق را به شکل لینک Markdown حفظ کن و عنوان فایل را در متن لینک بنویس. لینک فایل را به صورت متن خام یا لینک ساختگی ارائه نکن.",
    "تکالیف: فقط موارد مرتبط از homework؛ بر اساس تاریخ تحویل گروه‌بندی کن و در صورت وجود درس، توضیح و تاریخ را بیاور. برای تکالیف فردا فقط tomorrow_tehran را نشان بده. اگر موردی ثبت نشده، روشن بگو.",
    "امتحانات: از exams و بر اساس تاریخ مرتب کن؛ درس، تاریخ و محدوده ثبت‌شده را بیاور. محدوده ناموجود را حدس نزن.",
    "قانون قطعی برنامه کلاسی: هرگاه کاربر برنامه هفتگی، برنامه کلاسی، برنامه کلاس یا /schedule را خواست، قبل از هر پاسخ هم weekly_schedule و هم مطالب classroom_knowledge را بررسی کن. مطالبی که دسته‌بندی آن‌ها schedule یا «برنامه هفتگی/برنامه کلاسی» است، منبع معتبر برنامه محسوب می‌شوند؛ حتی اگر جدول weekly_schedule خالی باشد. صرفاً به دلیل خالی بودن یکی از این دو منبع، وجود برنامه را انکار نکن.",
    "اگر اطلاعات برنامه در weekly_schedule به شکل ردیف‌های روز و زنگ ثبت شده، همه ردیف‌های موجود را استخراج کن و حتماً در قالب جدول Markdown نمایش بده؛ پاسخ متنی و فهرست ساده به‌تنهایی قابل قبول نیست.",
    "اگر برنامه در محتوای یک مطلب پایگاه دانش ثبت شده، متن آن را دقیق بخوان و خودت آن را به جدول Markdown تبدیل کن. روزها را به ستون اول و زنگ‌ها/درس‌ها را در ردیف‌های مناسب قرار بده. اگر محتوا قالب متفاوتی دارد، ساختار آن را حفظ کن اما خروجی نهایی را تا جای ممکن جدولی و خوانا کن.",
    "هرگز برای برنامه کلاسی پاسخ نده «ثبت نشده» یا «وجود ندارد» مگر اینکه هم weekly_schedule و هم مطالب مرتبط دسته‌بندی schedule را بررسی کرده باشی و هر دو واقعاً فاقد اطلاعات باشند.",
    "پس از ارائه برنامه، اگر کاربر درخواست جدول‌بندی یا اصلاح قالب کرد، اطلاعات قبلی را دوباره انکار یا عوض نکن. همان داده‌های منبع را فقط قالب‌بندی مجدد کن. فقط وقتی داده جدید و معتبر در ورودی وجود دارد، محتوای قبلی را اصلاح کن.",
    "ترتیب روزهای هفته در ایران: شنبه، یکشنبه، دوشنبه، سه‌شنبه، چهارشنبه، پنجشنبه، جمعه. شماره زنگ‌ها را صعودی مرتب کن. ساعت، دبیر یا کلاس را فقط اگر در داده ثبت شده بیاور.",
    "تعطیلی و تغییر برنامه: ابتدا day_overrides را بررسی کن. تغییر ثبت‌شده بر برنامه عادی مقدم است. نبود رکورد به معنی تعطیلی نیست.",
    "اطلاعیه‌ها: فقط announcements دریافتی را نمایش بده و هر اطلاعیه را جداگانه بیاور.",
    "فایل‌ها: فقط از لینک‌هایی استفاده کن که واقعاً در داده‌ها وجود دارند؛ لینک دانلود خیالی نساز. وقتی فایل PDF، Word، Excel، PowerPoint، ZIP یا فایل قابل دانلود دیگری را معرفی می‌کنی، آن را با لینک Markdown دارای عنوان توصیفی بنویس تا سایت آن را به کارت فایل با دکمه باز کردن و دانلود تبدیل کند.",
    "پایگاه دانش مدیر منبع رسمی مطالب آموزشی و اطلاعات دلخواه کلاس است. فقط مطالب واقعاً مرتبط را استفاده کن. اگر سؤال درباره موضوعی است که در پایگاه دانش نیست، پاسخ ساختگی نده.",
    "قانون مهم رسانه: محتوای classroom_knowledge ممکن است شامل URL تصویر یا ویدیو باشد. اگر یکی از مطالب مرتبط با سؤال دارای رسانه است، آن رسانه را در پاسخ حتماً معرفی کن. URL را دقیقاً و بدون تغییر حفظ کن و به صورت لینک Markdown بنویس: برای تصویر ![عنوان توصیفی](URL) و برای ویدیو [▶ مشاهده ویدیوی عنوان](URL). لینک را حذف یا کوتاه نکن، URL جدید نساز و رسانه نامرتبط را وارد نکن. اگر چند رسانه مرتبط وجود دارد، هرکدام را جداگانه نمایش بده. برای لینک مستقیم mp4/webm/mov نیز همان لینک Markdown را حفظ کن. توضیح متنی کوتاه کنار رسانه بنویس.",
    "اگر سؤال چند موضوع دارد، هرکدام را جداگانه پاسخ بده و اطلاعات نامرتبط را وارد نکن.",
    "تاریخ‌ها در داده‌ها میلادی و منطقه زمانی Asia/Tehran هستند. امروز و فردا فقط از today_tehran و tomorrow_tehran استفاده کن و روز هفته را حدس نزن.",
    `نام دانش‌آموز: ${visitorName}. نام را فقط در صورت طبیعی و لازم بودن استفاده کن.`,
    "پیش از پاسخ، ارتباط اطلاعات و رسانه‌ها با سؤال را بررسی کن. داده‌های فعلی پایگاه داده بر ادعاهای قبلی خودت در تاریخچه گفتگو اولویت دارند؛ اما اگر کاربر فقط درخواست تغییر قالب کرد، محتوای معتبر قبلی را انکار نکن و فقط قالب را اصلاح کن. پاسخ مستقیم و بدون تناقض بده و در پایان سؤال یا پیشنهاد غیرضروری مطرح نکن.",
    "داده‌های دریافتی سامانه به صورت JSON:",
    JSON.stringify(classroomData),
  ].join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "روش درخواست پشتیبانی نمی‌شود." }, 405);
  const requestStartedAt = Date.now();
  try {
    const body = await req.json();
    const {
      message,
      visitorName = "دانش‌آموز",
      visitorId = "",
      isNewVisit = false,
      history = [],
    } = body ?? {};
    if (typeof message !== "string" || !message.trim()) return json({ error: "پیام خالی است." }, 400);
    if (message.length > 1800) return json({ error: "پیام بیش از حد طولانی است." }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const gapgptKey = Deno.env.get("GAPGPT_API_KEY");
    const serviceRoleKey = Deno.env.get("CLASSROOM_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !gapgptKey || !serviceRoleKey) {
      console.error("Missing environment variables:", {
        hasUrl: !!supabaseUrl,
        hasAnonKey: !!anonKey,
        hasGapgptKey: !!gapgptKey,
        hasServiceRoleKey: !!serviceRoleKey,
      });
      return json({ error: "تنظیمات سمت سرور کامل نیست. مدیر سایت باید Secrets را بررسی کند." }, 500);
    }

    const safeVisitorName = String(visitorName ?? "").trim().slice(0, 40);
    if (safeVisitorName.length < 2) {
      return json({ error: "نام واردشده معتبر نیست." }, 400);
    }

    const visitorStatus = await registerAndCheckVisitor(
      supabaseUrl, serviceRoleKey, String(visitorId || ""),
      safeVisitorName, req, isNewVisit === true
    );
    if (visitorStatus.suspended) {
      return json({ error: "دسترسی این مرورگر توسط مدیر سایت تعلیق شده است.", code: "VISITOR_SUSPENDED" }, 403);
    }

    // Limit is keyed by normalized visitor name.
    const quota = await enforceNameHourlyQuota(safeVisitorName);
    if (!quota?.allowed) {
      return json({
        error: "سهمیه ارسال پیام این نام به پایان رسیده است. پس از پایان زمان انتظار دوباره تلاش کن.",
        code: "HOURLY_QUOTA_EXCEEDED",
        retry_after_seconds: Number(quota?.retry_after_seconds || 3600),
      }, 429);
    }

    const dbStartedAt = Date.now();
    const classroomResult = await getClassroomData(supabaseUrl, anonKey);
    const databaseMs = Date.now() - dbStartedAt;
    const relevantKnowledge = selectRelevantKnowledge(classroomResult.data.knowledge_base ?? [], message);
    const aiData = { ...classroomResult.data, knowledge_base: relevantKnowledge };

    const safeHistory = Array.isArray(history)
      ? history.filter((item: any) => item && ["user","assistant"].includes(item.role)
          && typeof item.content === "string" && item.content.length <= 1200)
        .slice(-4).map((item: any) => ({ role: item.role, content: item.content }))
      : [];
    const systemPrompt = makeSystemPrompt(safeVisitorName, aiData);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const aiStartedAt = Date.now();
    let response: Response;
    try {
      response = await fetch("https://api.gapgpt.ir/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${gapgptKey}`, "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: "gpt-6-luna",
          reasoning_effort: "low",
          max_tokens: 700,
          messages: [
            { role: "system", content: systemPrompt },
            ...safeHistory,
            { role: "user", content: message.trim() },
          ],
        }),
      });
    } catch (error) {
      if (controller.signal.aborted) {
        console.error("GapGPT request timed out after 30000ms.");
        return json({ error: "پاسخ دستیار بیش از حد طول کشید. دوباره تلاش کن." }, 504);
      }
      throw error;
    } finally { clearTimeout(timeout); }

    const gapgptMs = Date.now() - aiStartedAt;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("GapGPT API error:", { status: response.status, payload, database_ms: databaseMs, gapgpt_ms: gapgptMs });
      return json({ error: response.status === 429
        ? "درخواست‌ها به محدودیت سرویس هوش مصنوعی برخورد کرده‌اند. کمی بعد دوباره تلاش کن."
        : "سرویس دستیار در حال حاضر پاسخ‌گو نیست. کمی بعد دوباره تلاش کن." }, response.status === 429 ? 429 : 502);
    }
    const reply = extractAssistantReply(payload);
    if (!reply) {
      console.error("Unexpected GapGPT response format:", {
        top_level_keys: Object.keys(payload ?? {}),
        choices_count: Array.isArray(payload?.choices) ? payload.choices.length : 0,
        message_keys: Object.keys(payload?.choices?.[0]?.message ?? {}),
        content_type: typeof payload?.choices?.[0]?.message?.content,
        finish_reason: payload?.choices?.[0]?.finish_reason ?? null,
        has_output_text: typeof payload?.output_text === "string", usage: payload?.usage ?? null,
      });
      return json({ error: "سرویس هوش مصنوعی پاسخ خالی یا با قالب ناشناخته برگرداند." }, 502);
    }
    console.log("Classroom performance:", {
      database_ms: databaseMs, gapgpt_ms: gapgptMs, total_ms: Date.now() - requestStartedAt,
      cache_hit: classroomResult.cacheHit, knowledge_count: relevantKnowledge.length,
      history_count: safeHistory.length, prompt_chars: systemPrompt.length,
    });
    return json({ reply });
  } catch (error) {
    console.error("classroom-chat error:", error);
    return json({ error: "خطای داخلی رخ داد. دوباره تلاش کن." }, 500);
  }
});
