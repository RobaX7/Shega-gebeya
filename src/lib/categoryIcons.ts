import {
  Smartphone, Laptop, Headphones, Tv, Camera, Gamepad2, Shirt, ShoppingBag,
  Sparkles, Gem, Scissors, Brush, Sofa, Utensils, Coffee, Plane, Car, Wrench,
  BookOpen, GraduationCap, Stethoscope, Dumbbell, Baby, PawPrint, Music, Video,
  Palette, Code2, MonitorSmartphone, Cloud, ShieldCheck, Megaphone, Send,
  Instagram, Youtube, Share2, Gift, Ticket, CreditCard, Store, Briefcase,
  TrendingUp, Layers, Globe, PenTool, FileText, Languages, Package, Rocket,
  Clapperboard, Cpu, Monitor
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * One icon set (Lucide, weight 2) for every category, matched by name.
 * Each category gets its own distinct glyph: keyword match first, then a
 * deterministic allocation that never repeats inside the same screen.
 */
const RULES: Array<[RegExp, LucideIcon]> = [
  // Social / platforms — checked before the generic "media" rules below.
  [/tiktok|tik tok/i, Clapperboard],
  [/telegram/i, Send],
  [/instagram/i, Instagram],
  [/youtube|you tube/i, Youtube],
  [/facebook|meta\b/i, Share2],
  [/twitter|\bx\b|social/i, Megaphone],
  [/\bai\b|artificial intelligence|chatgpt|gpt|copilot/i, Cpu],
  // Software & digital
  [/software|license|windows|office|antivirus|app\b|application/i, Code2],
  [/template|theme|ui kit|web ?site|landing/i, Layers],
  [/hosting|domain|server|vps|cloud/i, Cloud],
  [/vpn|security|protect/i, ShieldCheck],
  [/course|class|tutorial|learn|training/i, GraduationCap],
  [/ebook|e-book|book|novel|pdf/i, BookOpen],
  [/design|graphic|logo|photo ?shop|editing/i, Palette],
  [/writing|copy|content|blog/i, PenTool],
  [/translat|language/i, Languages],
  [/document|resume|cv\b/i, FileText],
  [/boost|follower|smm|marketing|ads?\b/i, TrendingUp],
  [/subscription|streaming|netflix|spotify/i, Tv],
  // Devices
  [/\belectronic|gadget|device|appliance/i, Monitor],
  [/phone|mobile|smartphone|iphone|android|\bsim\b/i, Smartphone],
  [/laptop|computer|macbook|pc\b|desktop/i, Laptop],
  [/headphone|earbud|audio|speaker|sound/i, Headphones],
  [/tv\b|television|screen|monitor/i, MonitorSmartphone],
  [/camera|lens|photograph/i, Camera],
  [/game|gaming|console|playstation|xbox|steam/i, Gamepad2],
  [/watch|wearable/i, Gem],
  // Fashion & home
  [/fashion|clothing|cloth|dress|shirt|wear|abaya|habesha/i, Shirt],
  [/shoe|sneaker|bag|accessor|jewel|gold/i, ShoppingBag],
  [/beauty|cosmetic|skin|makeup|perfume/i, Sparkles],
  [/hair|salon|barber|scissor/i, Scissors],
  [/art|craft|paint|handmade/i, Brush],
  [/home|furniture|decor|kitchen|sofa|interior/i, Sofa],
  [/food|restaurant|meal|grocery|snack/i, Utensils],
  [/drink|coffee|tea|juice|beverage/i, Coffee],
  [/travel|tour|trip|hotel|ticket to/i, Plane],
  [/\bcar\b|\bcars\b|vehicle|motorbike|\btyre|spare part/i, Car],
  [/tool|hardware|repair|construction/i, Wrench],
  [/health|medical|pharma|clinic|doctor/i, Stethoscope],
  [/fitness|gym|sport|workout/i, Dumbbell],
  [/baby|kid|child|toy/i, Baby],
  [/pet|animal|dog|cat\b/i, PawPrint],
  [/music|instrument|song|audio file/i, Music],
  [/video|film|movie|animation/i, Video],
  [/gift|voucher|card\b/i, Gift],
  [/event|concert|ticket/i, Ticket],
  [/finance|bank|money|payment|wallet|loan/i, CreditCard],
  [/service|repair|install|maintenance/i, Wrench],
  [/business|agency|consult/i, Briefcase],
  [/\bjob\b|career|freelance|hire/i, Rocket],
  [/store|shop|market/i, Store],
  [/education|school|university/i, GraduationCap],
  [/digital|download|file|account/i, Package],
  [/global|international|import/i, Globe]
];

const FALLBACK: LucideIcon[] = [
  Package, Layers, Sparkles, Gift, Store, Globe, Rocket, Briefcase,
  TrendingUp, Palette, Music, Video, ShoppingBag, Cloud, Camera, BookOpen,
  Utensils, Plane, Wrench, Ticket
];

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};

/** Keyword icon for a category, or null when nothing matches. */
export function matchCategoryIcon(name: string): LucideIcon | null {
  for (const [re, Icon] of RULES) if (re.test(name)) return Icon;
  return null;
}

/**
 * Icon per category id, guaranteed unique across the given list
 * (as long as the list is no longer than the icon pool).
 */
export function assignCategoryIcons(
  cats: Array<{ id: string; name: string }>
): Record<string, LucideIcon> {
  const used = new Set<LucideIcon>();
  const out: Record<string, LucideIcon> = {};

  for (const c of cats) {
    const matched = matchCategoryIcon(c.name);
    if (matched && !used.has(matched)) {
      out[c.id] = matched;
      used.add(matched);
    }
  }

  for (const c of cats) {
    if (out[c.id]) continue;
    const start = hash(c.id || c.name) % FALLBACK.length;
    let icon = FALLBACK[start];
    for (let step = 0; step < FALLBACK.length && used.has(icon); step++) {
      icon = FALLBACK[(start + step + 1) % FALLBACK.length];
    }
    out[c.id] = icon;
    used.add(icon);
  }

  return out;
}

/* ----------------------------------------------------------------
   Pastel tints. Each category gets one soft, low-saturation circle.
   Colours are CSS-variable triplets defined in index.css, so the same
   tint is legible in light and dark without hardcoding a hex here.
   ---------------------------------------------------------------- */
const TINT_NAMES = ['green', 'amber', 'blue', 'rose', 'violet', 'teal', 'orange', 'indigo'] as const;

export interface CategoryTint {
  /** tinted circle background */
  bg: string;
  /** icon / accent colour on that circle */
  fg: string;
  /** very soft wash for larger surfaces */
  wash: string;
}

/** Stable tint for a category. Pass the list index to guarantee neighbouring variety. */
export function categoryTint(key: string, index?: number): CategoryTint {
  const slot = typeof index === 'number'
    ? ((index % TINT_NAMES.length) + TINT_NAMES.length) % TINT_NAMES.length
    : hash(key) % TINT_NAMES.length;
  const v = `var(--tint-${TINT_NAMES[slot]})`;
  return {
    bg: `rgb(${v} / var(--cat-tint-alpha, 0.16))`,
    fg: `rgb(${v})`,
    wash: `rgb(${v} / 0.08)`
  };
}

/** The single icon for a category outside of a list context. */
export function categoryIcon(name: string, id = ''): LucideIcon {
  const matched = matchCategoryIcon(name);
  if (matched) return matched;
  return FALLBACK[hash(id || name) % FALLBACK.length];
}
