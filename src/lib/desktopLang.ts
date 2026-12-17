import { useEffect, useState } from 'react';

/**
 * Desktop-only language switch (English / Amharic) for the storefront chrome:
 * top bar, home sections and footer. Products, orders and mobile stay as they
 * are. The choice is stored locally and reused on the next visit.
 */
export type DesktopLang = 'en' | 'am';

const KEY = 'sg_desktop_lang';

const EN = {
  navHome: 'Home',
  navCategories: 'Categories',
  navShop: 'Shop',
  navPricing: 'Pricing',
  navSupport: 'Support',
  signIn: 'Sign in',
  createAccount: 'Create account',
  search: 'Search',
  saved: 'Saved items',
  deals: 'Deals and messages',
  wallet: 'Wallet',
  notifications: 'Notifications',
  profile: 'Profile',
  language: 'Language',
  themeLight: 'Switch to light mode',
  themeDark: 'Switch to dark mode',

  heroEyebrow: "Ethiopia's digital marketplace",
  heroTitleA: 'Everything digital.',
  heroTitleB: 'Delivered in seconds.',
  heroSub: 'AI tools, game top-ups, subscriptions and seller services — paid in Birr.',
  heroStart: 'Start shopping',
  heroView: 'View prices',
  trustDelivery: 'Instant delivery',
  trustWarranty: '7-day warranty',
  trustSupport: '24/7 support',

  brandsTitle: 'Brands on Shega Gebeya',
  newArrivals: 'New arrivals',
  viewAll: 'View all',
  topCategories: 'Top categories',
  items: 'items',
  trending: 'Trending this week',
  bulkTitle: 'Buy more, pay less.',
  bulkSub: 'Add more units in the shop and the total updates as you go.',
  bulkCta: 'Open shop',
  statProducts: 'Products',
  statCategories: 'Categories',
  statInStock: 'In stock',

  testimonialsTitle: 'Loved by shoppers',
  t1: 'Paid with Telebirr and got my subscription link right away. No back and forth.',
  t1Name: 'Hanna M.',
  t1Role: 'Buyer, Addis Ababa',
  t2: 'The wallet makes repeat orders easy. I top up once and buy what I need in seconds.',
  t2Name: 'Dawit T.',
  t2Role: 'Buyer, Hawassa',
  t3: 'I sell design templates here. Orders and payouts are clear in the seller dashboard.',
  t3Name: 'Liya A.',
  t3Role: 'Seller, Addis Ababa',

  howTitle: 'How it works',
  step1Title: 'Pick a product',
  step1Sub: 'Browse by category or search for what you need.',
  step2Title: 'Pay your way',
  step2Sub: 'Use Telebirr, CBE or your Shega wallet.',
  step3Title: 'Get it instantly',
  step3Sub: 'Digital items arrive right after payment clears.',

  faqTitle: 'Questions, answered',
  faq1Q: 'How fast is delivery?',
  faq1A: 'Digital products arrive right after payment is confirmed. Most orders finish in seconds, and seller services follow the delivery time shown on the product page.',
  faq2Q: 'Which payment methods can I use?',
  faq2A: 'Pay with Telebirr, CBE bank transfer or your Shega wallet. Wallet balance also works for one-tap checkout.',
  faq3Q: 'Is there a warranty?',
  faq3A: 'Yes. If a product does not arrive or does not work as described, contact support within 7 days and we will help with a fix or a refund.',
  faq4Q: 'How do I reach support?',
  faq4A: 'Open the support chat from your order or your account. Our team replies 24/7.',

  shopByCategory: 'Shop by category',
  sellerMarketplace: 'Seller marketplace',
  startSelling: 'Have something to sell?',
  startSellingSub: 'Reach buyers across Ethiopia. Manage products, orders and payouts from one dashboard.',
  startSellingCta: 'Start selling',

  footerShop: 'Shop',
  footerAccount: 'Account',
  footerResources: 'Resources',
  footerContact: 'Contact',
  footerHelp: 'Help and support',
  footerAbout: 'About Shega',
  footerTerms: 'Terms of service',
  footerPrivacy: 'Privacy policy',
  footerOrders: 'My orders',
  footerWallet: 'Wallet',
  footerSaved: 'Saved items',
  footerDeals: 'Deals and messages',
  footerHotDeals: 'Hot deals',
  footerShopAll: 'All products',
  footerNewArrivals: 'New arrivals',
  footerCategories: 'Categories',
  footerRights: 'All rights reserved.',
  footerTagline: "Ethiopia's digital marketplace. Pay in Birr, get it instantly.",
  footerPayments: 'Accepted payments',
  footerSupportChat: 'Support chat',
  signOut: 'Sign out',
  browse: 'Browse'
} as const;

export type DesktopLangKey = keyof typeof EN;

const AM: Record<DesktopLangKey, string> = {
  navHome: 'መነሻ',
  navCategories: 'ምድቦች',
  navShop: 'ሱቅ',
  navPricing: 'ዋጋዎች',
  navSupport: 'ድጋፍ',
  signIn: 'ግባ',
  createAccount: 'መለያ ክፈት',
  search: 'ፍለጋ',
  saved: 'የተቀመጡ',
  deals: 'ውይይቶች',
  wallet: 'ቦርሳ',
  notifications: 'ማሳወቂያዎች',
  profile: 'መገለጫ',
  language: 'ቋንቋ',
  themeLight: 'ወደ ብርሃን ገጽታ ቀይር',
  themeDark: 'ወደ ጨለማ ገጽታ ቀይር',

  heroEyebrow: 'የኢትዮጵያ ዲጂታል ገበያ',
  heroTitleA: 'ሁሉም ዲጂታል።',
  heroTitleB: 'በሰከንዶች ይደርሳል።',
  heroSub: 'AI መሣሪያዎች፣ ጌም ቶፕ-አፖች፣ ምዝገባዎች እና የሻጭ አገልግሎቶች — በብር ይክፈሉ።',
  heroStart: 'ግዢ ጀምር',
  heroView: 'ዋጋዎችን ተመልከት',
  trustDelivery: 'ፈጣን ማድረስ',
  trustWarranty: 'የ7 ቀን ዋስትና',
  trustSupport: '24/7 ድጋፍ',

  brandsTitle: 'በሸጋ ገበያ ላይ ያሉ ብራንዶች',
  newArrivals: 'አዲስ የገቡ',
  viewAll: 'ሁሉንም ተመልከት',
  topCategories: 'ዋና ምድቦች',
  items: 'እቃዎች',
  trending: 'ይህን ሳምንት በመለዋወጥ ላይ',
  bulkTitle: 'የበለጠ ግዛ፣ ትንሽ ክፈል።',
  bulkSub: 'ብዛት በሱቁ ውስጥ ጨምር — ጠቅላላ ዋጋው ወዲያውኑ ይታያል።',
  bulkCta: 'ሱቅ ክፈት',
  statProducts: 'ምርቶች',
  statCategories: 'ምድቦች',
  statInStock: 'በክምችት ላይ',

  testimonialsTitle: 'ደንበኞች ምን ይላሉ',
  t1: 'በቴሌብር ከፍዬ የምዝገባ ማገናኛዬን ወዲያውኑ አገኘሁ። ምንም መጠበቅ አልነበረብኝም።',
  t1Name: 'ሃና ሜ.',
  t1Role: 'ገዢ፣ አዲስ አበባ',
  t2: 'ቦርሳው የድግግሞሽ ግዢን ቀላል ያደርገዋል። አንድ ጊዜ ሞልቼ የፈለግኩትን በሰከንዶች እገዛለሁ።',
  t2Name: 'ዳዊት ተ.',
  t2Role: 'ገዢ፣ ሀዋሳ',
  t3: 'እዚህ የዲዛይን አብነቶችን እሸጣለሁ። ትዕዛዞችና ክፍያዎች በሻጭ ዳሽቦርድ ላይ ግልጽ ናቸው።',
  t3Name: 'ሊያ አ.',
  t3Role: 'ሻጭ፣ አዲስ አበባ',

  howTitle: 'እንዴት ይሠራል',
  step1Title: 'ምርት ይምረጡ',
  step1Sub: 'በምድብ ይመልከቱ ወይም የፈለጉትን ይፈልጉ።',
  step2Title: 'በሚመችዎት ይክፈሉ',
  step2Sub: 'ቴሌብር፣ CBE ወይም የሸጋ ቦርሳ ይጠቀሙ።',
  step3Title: 'ወዲያውኑ ይቀበሉ',
  step3Sub: 'ዲጂታል እቃዎች ክፍያው ከተረጋገጠ በኋላ ወዲያውኑ ይደርሳሉ።',

  faqTitle: 'ተደጋጋሚ ጥያቄዎች',
  faq1Q: 'ማድረሱ ምን ያህል ፈጣን ነው?',
  faq1A: 'ዲጂታል ምርቶች ክፍያው ከተረጋገጠ በኋላ ወዲያውኑ ይደርሳሉ። አብዛኞቹ ትዕዛዞች በሰከንዶች ይጠናቀቃሉ፤ የሻጭ አገልግሎቶች ግን በምርቱ ገጽ የተጻፈውን ጊዜ ይከተላሉ።',
  faq2Q: 'በምን መክፈል እችላለሁ?',
  faq2A: 'በቴሌብር፣ በCBE የባንክ ዝውውር ወይም በሸጋ ቦርሳ ይክፈሉ። በቦርሳ ሂሳብም በአንድ ጠቅታ መክፈል ይችላሉ።',
  faq3Q: 'ዋስትና አለ?',
  faq3A: 'አዎ። ምርቱ ካልደረሰ ወይም እንደተገለጸው ካልሠራ፣ በ7 ቀን ውስጥ ድጋፍ ያግኙ፤ እናስተካክላለን ወይም እንመልሳለን።',
  faq4Q: 'ድጋፍ እንዴት አገኛለሁ?',
  faq4A: 'ከትዕዛዝዎ ወይም ከመለያዎ የድጋፍ ውይይት ይክፈቱ። ቡድናችን 24/7 ይመልሳል።',

  shopByCategory: 'በምድብ ይግዙ',
  sellerMarketplace: 'የሻጮች ገበያ',
  startSelling: 'መሸጥ ይፈልጋሉ?',
  startSellingSub: 'በመላው ኢትዮጵያ ገዢዎችን ያግኙ። ምርቶችን፣ ትዕዛዞችንና ክፍያዎችን በአንድ ዳሽቦርድ ያስተዳድሩ።',
  startSellingCta: 'መሸጥ ጀምር',

  footerShop: 'ሱቅ',
  footerAccount: 'መለያ',
  footerResources: 'መረጃዎች',
  footerContact: 'አግኙን',
  footerHelp: 'እርዳታና ድጋፍ',
  footerAbout: 'ስለ ሸጋ',
  footerTerms: 'የአገልግሎት ውሎች',
  footerPrivacy: 'የግላዊነት መጠበቂያ',
  footerOrders: 'የእኔ ትዕዛዞች',
  footerWallet: 'ቦርሳ',
  footerSaved: 'የተቀመጡ',
  footerDeals: 'ውይይቶች',
  footerHotDeals: 'ልዩ ቅናሾች',
  footerShopAll: 'ሁሉም ምርቶች',
  footerNewArrivals: 'አዲስ የገቡ',
  footerCategories: 'ምድቦች',
  footerRights: 'መብቱ በህግ የተጠበቀ ነው።',
  footerTagline: 'የኢትዮጵያ ዲጂታል ገበያ። በብር ይክፈሉ፣ ወዲያውኑ ይቀበሉ።',
  footerPayments: 'የክፍያ መንገዶች',
  footerSupportChat: 'የድጋፍ ውይይት',
  signOut: 'ውጣ',
  browse: 'አስስ'
};

function readLang(): DesktopLang {
  try {
    return localStorage.getItem(KEY) === 'am' ? 'am' : 'en';
  } catch {
    return 'en';
  }
}

let current: DesktopLang = readLang();
const listeners = new Set<() => void>();

export function setDesktopLang(lang: DesktopLang) {
  current = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* storage blocked */ }
  try { document.documentElement.lang = lang === 'am' ? 'am' : 'en'; } catch { /* ignore */ }
  listeners.forEach((fn) => fn());
}

export function useDesktopLang() {
  const [lang, setLang] = useState<DesktopLang>(current);

  useEffect(() => {
    const fn = () => setLang(current);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);

  const t = (key: DesktopLangKey) => (lang === 'am' ? AM[key] : EN[key]);
  return { lang, t, setLang: setDesktopLang };
}
