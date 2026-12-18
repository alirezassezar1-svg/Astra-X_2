/**
 * cropKnowledge.js — Loader & query helpers for cropKnowledgeBase.json,
 * plus exact Asia/Tehran date handling & Solar Hijri (Jalali / Persian) calendar conversion.
 */

let cachedDb = null;

export async function loadCropKnowledgeBase() {
  if (cachedDb) return cachedDb;
  const resp = await fetch('./cropKnowledgeBase.json');
  if (!resp.ok) {
    throw new Error(`Failed to load cropKnowledgeBase.json (${resp.status})`);
  }
  cachedDb = await resp.json();
  return cachedDb;
}

export function getCropDbSync() {
  return cachedDb;
}

export function setCropDbSync(db) {
  cachedDb = db;
}

export function findCropById(id) {
  return cachedDb?.crops?.find((c) => c.id === id) ?? null;
}

export function findCropByQuery(text) {
  if (!cachedDb || !text) return null;
  const q = text.toLowerCase();
  // Sort by longest Persian/English name first to prefer specific matches (e.g. "ذرت علوفه‌ای" over "ذرت")
  const sorted = [...cachedDb.crops].sort(
    (a, b) => Math.max(b.nameFa.length, b.nameEn.length) - Math.max(a.nameFa.length, a.nameEn.length)
  );
  for (const crop of sorted) {
    if (q.includes(crop.id.replace(/_/g, ' ')) || q.includes(crop.nameEn.toLowerCase()) || text.includes(crop.nameFa)) {
      return crop;
    }
  }
  // Common Persian aliases
  const aliases = [
    ['گندم', 'wheat'],
    ['جو', 'barley'],
    ['برنج', 'rice'],
    ['چلتوک', 'rice'],
    ['ذرت علوفه', 'forage_maize'],
    ['ذرت', 'maize'],
    ['سورگوم علوفه', 'forage_sorghum'],
    ['سورگوم', 'sorghum'],
    ['ارزن', 'millet'],
    ['گوجه', 'tomato'],
    ['خیار', 'cucumber'],
    ['پیاز', 'onion'],
    ['هویج', 'carrot'],
    ['کاهو', 'lettuce'],
    ['سیب‌زمینی', 'potato'],
    ['سیب زمینی', 'potato'],
    ['کلم', 'cabbage'],
    ['اسفناج', 'spinach'],
    ['بادمجان', 'eggplant'],
    ['فلفل', 'bell_pepper'],
    ['نخود', 'chickpea'],
    ['عدس', 'lentil'],
    ['لوبیا', 'beans'],
    ['سویا', 'soybean'],
    ['ماش', 'mung_bean'],
    ['باقلا', 'broad_bean'],
    ['نیشکر', 'sugarcane'],
    ['پنبه', 'cotton'],
    ['کلزا', 'rapeseed'],
    ['آفتابگردان', 'sunflower'],
    ['کنجد', 'sesame'],
    ['چغندر', 'sugar_beet'],
    ['یونجه', 'alfalfa'],
    ['شبدر', 'clover'],
    ['هندوانه', 'watermelon'],
    ['خربزه', 'melon'],
    ['طالبی', 'cantaloupe'],
    ['کدو', 'pumpkin'],
    ['خرما', 'date_palm'],
    ['نخل', 'date_palm'],
    ['مرکبات', 'citrus'],
    ['پرتقال', 'citrus'],
    ['انار', 'pomegranate'],
    ['انگور', 'grape'],
    ['زیتون', 'olive'],
    ['انجیر', 'fig'],
  ];
  for (const [needle, id] of aliases) {
    if (text.includes(needle)) {
      return findCropById(id);
    }
  }
  return null;
}

export const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

/**
 * Standard Gregorian to Jalali (Solar Hijri) conversion (Borkowski / Jalaali algorithm).
 */
export function gregorianToJalali(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm, jd;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return { jy, jm, jd };
}

export function formatJalaliFromIso(isoDate, includeYear = true) {
  if (!isoDate || isoDate.length < 10) return '--';
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  const d = Number(isoDate.slice(8, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate;
  const { jy, jm, jd } = gregorianToJalali(y, m, d);
  const monthName = JALALI_MONTHS[jm - 1] ?? String(jm);
  return includeYear ? `${jd} ${monthName} ${jy}` : `${jd} ${monthName}`;
}

export function formatDualDate(isoDate, lang = 'fa') {
  if (!isoDate) return '--';
  const clean = isoDate.slice(0, 10);
  if (lang === 'fa') {
    return `${formatJalaliFromIso(clean)} (${clean})`;
  }
  return `${clean} (${formatJalaliFromIso(clean, false)})`;
}

export function getTehranTodayIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate, deltaDays) {
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenIso(startIso, endIso) {
  const a = new Date(`${startIso.slice(0, 10)}T12:00:00Z`).getTime();
  const b = new Date(`${endIso.slice(0, 10)}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86400_000);
}
