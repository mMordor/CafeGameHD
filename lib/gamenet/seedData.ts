// Starter content for the /gamenet page: the sample items that used to be hard-coded in the
// components. `npm run seed:gamenet` inserts them into every EMPTY block (never touches a block
// that already has items). Edit or delete them afterwards from the admin dashboard.
import { MENU } from "../menu";
import type { ResourceName } from "./resources";

const DAY = 24 * 60 * 60 * 1000;

// Next Thursday at the given hour (14 or 17) Tehran time (UTC+03:30, no daylight saving), at least a day ahead.
function nextThursday(hour: number, from: Date = new Date()): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1, hour - 4, 30));
  while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

export function seedData(now: Date = new Date()): Record<ResourceName, Record<string, unknown>[]> {
  return {
    slides: [
      {
        badge: "اعلان ویژه کلوب",
        title: "افتتاح سالن اختصاصی شبیه‌سازهای فرمول ۱ و گرافیک RTX 5090",
        description: "فاز جدید توسعه مجموعه با ۵ استیج شبیه‌ساز موشن و مانیتورهای ۴۹ اینچ خمیده اولد آماده میزبانی از گیمرهای حرفه‌ای است.",
        buttonText: "رزرو نوبت تست",
        buttonLink: "/reserve",
        posterUrl: "/images/about/1big.jpg",
      },
      {
        badge: "تجهیزات نسل جدید",
        title: "ورود کنسول‌های PS5 Pro به لانژ VIP همراه با دسته‌های DualSense Edge",
        description: "تجربه واقعی رزولوشن 4K 120Hz و بهترین بازی‌های روز دنیا در محیطی کاملاً اختصاصی و آکوستیک.",
        buttonText: "مشاهده امکانات VIP",
        buttonLink: "/reserve",
        posterUrl: "/images/about/2big.jpg",
      },
      {
        badge: "مسابقات هفتگی",
        title: "تورنمنت بزرگ Valorant و EA Sports FC 25 با جوایز نقدی",
        description: "اسکواد خود را آماده کنید و در رقابت‌های تیمی با پینگ تک‌رقمی و مانیتورهای ۵۴۰ هرتز شرکت کنید.",
        buttonText: "ثبت‌نام در مسابقات",
        buttonLink: "#tournaments",
        posterUrl: "/images/about/3big.jpg",
      },
    ],
    news: [
      {
        category: "پروفایل ماه سیستم‌ها",
        color: "fuchsia",
        title: "نصب آپدیت سیزن جدید Call of Duty & Valorant",
        summary: "تمام ۲۰ کلاینت گیمینگ با آخرین پچ و خنک‌کننده‌های بهینه‌سازی شده مجهز شدند. آماده رقابت در رنک‌های بالا باشید.",
        publishedAt: now.toISOString(),
      },
      {
        category: "تجهیزات جدید",
        color: "amber",
        title: "ورود کنسول‌های نسل جدید PS5 Pro به لانژ VIP",
        summary: "پشتیبانی کامل از رزولوشن 4K 120Hz و مانیتورهای OLED با دسته‌های DualSense Edge. تجربه واقعی EA Sports FC 25 امروز شروع شد.",
        linkText: "مشاهده امکانات VIP",
        linkUrl: "/reserve",
        publishedAt: new Date(now.getTime() - 2 * DAY).toISOString(),
      },
      {
        category: "کافه و امکانات",
        color: "rose",
        title: "منوی ویژه نوشیدنی‌های انرژی‌بخش باریستا",
        summary: "مجموعه‌ای متنوع از نوشیدنی‌های قهوه تخصصی و ساندویچ‌های انتخابی مناسب برای ساعات طولانی گیم‌پلی و استریم سیستم بدون وقفه.",
        linkText: "مشاهده منوی کافه",
        linkUrl: "/cafe",
        publishedAt: new Date(now.getTime() - 3 * DAY).toISOString(),
      },
    ],
    games: [
      { title: "FIFA / eFootball", category: "Sport", description: "پاس بده، دریبل بزن و با یه گل تماشایی، بازی رو به نام خودت تموم کن.", imageUrl: "/images/about/1big.jpg" },
      { title: "Call of Duty / CS / Rainbow Six", category: "Shooter", description: "دقت، سرعت و تاکتیک؛ هر شلیک می‌تونه بازی رو عوض کنه.", imageUrl: "/images/about/2big.jpg" },
      { title: "Dota 2 / شصتی", category: "Strategy", description: "قهرمانت رو بساز، تیمت رو رهبری کن و آخرین ضربه رو به Ancient بزن.", imageUrl: "/images/about/4big.jpg" },
      { title: "Fortnite / PUBG", category: "Battle Royale", description: "آخرین بازمانده کیست؟ فرود بیا، لوت کن و تا آخرین حلقه زنده بمون.", imageUrl: "/images/about/3big.jpg" },
    ],
    events: [
      {
        status: "open",
        gameName: "Valorant Clutch Battle",
        title: "تورنمنت منطقه‌ای ولورانت (Valorant Clutch Battle)",
        description: "رقابت تیمی ۵ به ۵ در سرورهای خاورمیانه با سیستم‌های اختصاصی ۵۴۰ هرتز و هدست‌های استودیویی.",
        prizePool: 35_000_000,
        capacityTotal: 16,
        capacityFilled: 0,
        startAt: nextThursday(14, now),
        accent: "cyan",
        registration: "site",
        buttonText: "ثبت‌نام اسکواد",
      },
      {
        status: "open",
        gameName: "EA Sports FC 25 (PS5 Pro)",
        title: "کاپ هفتگی EA Sports FC 25 (فیفا ۲۵)",
        description: "رقابت انفرادی 1v1 در لانژ VIP کنسول با تلویزیون‌های اولد گیمینگ و دسته‌های DualSense Edge.",
        prizePool: 20_000_000,
        capacityTotal: 32,
        capacityFilled: 0,
        startAt: nextThursday(17, now),
        accent: "fuchsia",
        registration: "site",
        buttonText: "ثبت‌نام در مسابقه",
      },
    ],
    // The café's default items and prices (lib/menu.ts); edit them in the dashboard afterwards.
    menu: MENU.flatMap((c) => c.items.map((i) => ({ category: c.id, name: i.name, price: i.price, description: i.description ?? "" }))),
    // Sample videos: replace them with your own Aparat/YouTube links or mp4 files.
    videos: [
      { title: "ویدیوی معرفی مجموعه", category: "gamenet", sourceUrl: "https://www.aparat.com/v/rqi5u7c", duration: "", thumbnailUrl: "/images/about/1big.jpg" },
      { title: "هایلایت فینال تورنمنت بزرگ CS2 و Valorant", category: "gamenet", sourceUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4", duration: "02:45", thumbnailUrl: "/images/about/2big.jpg" },
      { title: "آماده‌سازی نوشیدنی‌های انرژی‌زا و قهوه‌های تخصصی بار", category: "cafe", sourceUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4", duration: "01:12", thumbnailUrl: "/images/about/4big.jpg" },
    ],
  };
}
