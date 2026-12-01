import {
  PenTool, Video, GraduationCap, PlayCircle, BarChart3, Code2, Sparkles, BookOpen,
  TrendingUp, ShieldCheck, CheckSquare, Wrench, Search, FileText, Handshake,
  Crown, Briefcase, Wallet, Film, Heart, Activity, Megaphone, Image, Palette,
  Tag, Utensils, Music, Layers, Store, Package, Globe, Smartphone, Shirt, Plane
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * One icon set (Lucide) for every category, matched by NAME or SLUG.
 * Never by list index: a category must keep the same glyph everywhere, and
 * an unknown category gets the neutral tag, not a random icon.
 */

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Exact (normalised) names and slugs. Checked before any keyword rule. */
const EXACT: Record<string, LucideIcon> = {
  design: PenTool,
  'design and video': Video,
  'design video': Video,
  video: Video,
  education: GraduationCap,
  'education and learning': GraduationCap,
  courses: PlayCircle,
  course: PlayCircle,
  'online courses': PlayCircle,
  data: BarChart3,
  'data and analytics': BarChart3,
  analytics: BarChart3,
  software: Code2,
  'software and apps': Code2,
  ai: Sparkles,
  'ai tools': Sparkles,
  'artificial intelligence': Sparkles,
  books: BookOpen,
  book: BookOpen,
  ebooks: BookOpen,
  'social media boosting': TrendingUp,
  'social media': Megaphone,
  boosting: TrendingUp,
  smm: TrendingUp,
  marketing: Megaphone,
  vpn: ShieldCheck,
  'vpn and security': ShieldCheck,
  productivity: CheckSquare,
  'productivity and education': CheckSquare,
  tools: Wrench,
  research: Search,
  documents: FileText,
  services: Handshake,
  memberships: Crown,
  membership: Crown,
  business: Briefcase,
  finance: Wallet,
  'finance and banking': Wallet,
  entertainment: Film,
  lifestyle: Heart,
  'health and fitness': Activity,
  health: Activity,
  fitness: Activity,
  media: Image,
  art: Palette,
  'art and craft': Palette,
  accounts: Smartphone,
  fashion: Shirt,
  travel: Plane,
  'food and drinks': Utensils,
  music: Music,
  templates: Layers,
  packages: Package
};

/** Ordered keyword rules for names that are not in EXACT. Specific first. */
const RULES: Array<[RegExp, LucideIcon]> = [
  [/graduation|education|school|university|academy|learn/i, GraduationCap],
  [/course|class|tutorial|training|lesson/i, PlayCircle],
  [/\bai\b|artificial intelligence|chatgpt|\bgpt\b|prompt/i, Sparkles],
  [/data|analytic|dashboard|statistic|spreadsheet/i, BarChart3],
  [/code|software|developer|programming|script|plugin/i, Code2],
  [/vpn|security|protect|password/i, ShieldCheck],
  [/boost|follower|smm|social/i, TrendingUp],
  [/market|ads?\b|advertis|campaign/i, Megaphone],
  [/productiv|task|planner|notion|organis/i, CheckSquare],
  [/design|graphic|logo|brand|figma|canva/i, PenTool],
  [/video|film|movie|animation|youtube|tiktok/i, Video],
  [/photo|image|stock|picture/i, Image],
  [/paint|art\b|craft|illustrat/i, Palette],
  [/document|resume|\bcv\b|pdf|template/i, FileText],
  [/research|search|lookup/i, Search],
  [/book|ebook|novel|reading/i, BookOpen],
  [/member|vip|premium|subscri|crown/i, Crown],
  [/handshake|service|agency|freelanc|consult|hire/i, Handshake],
  [/business|company|office|enterprise/i, Briefcase],
  [/finance|bank|money|payment|wallet|loan|crypto/i, Wallet],
  [/entertain|stream|netflix|spotify|game/i, Film],
  [/health|fitness|gym|sport|medical/i, Activity],
  [/life|beauty|skin|home|decor/i, Heart],
  [/tool|hardware|repair|wrench/i, Wrench],
  [/store|shop|marketplace/i, Store],
  [/phone|mobile|android|iphone|sim\b/i, Smartphone],
  [/fashion|clothing|cloth|wear|shirt/i, Shirt],
  [/travel|tour|hotel|flight/i, Plane],
  [/food|restaurant|grocery|drink|coffee/i, Utensils],
  [/music|audio|sound|song/i, Music],
  [/global|international|import|world/i, Globe]
];

export function matchCategoryIcon(name: string): LucideIcon | null {
  const key = normalize(name);
  if (!key) return null;
  if (EXACT[key]) return EXACT[key];
  for (const [re, Icon] of RULES) if (re.test(name)) return Icon;
  return null;
}

/** The single icon for a category. Unknown categories get the neutral tag. */
export function categoryIcon(name: string, id = ''): LucideIcon {
  return matchCategoryIcon(name) ?? matchCategoryIcon(id) ?? Tag;
}

/**
 * Icon per category id. Kept for the Browse screen; it is now a pure lookup,
 * so two similarly named categories may share a glyph instead of one of them
 * silently receiving an unrelated icon.
 */
export function assignCategoryIcons(
  cats: Array<{ id: string; name: string }>
): Record<string, LucideIcon> {
  const out: Record<string, LucideIcon> = {};
  for (const c of cats) out[c.id] = categoryIcon(c.name, c.id);
  return out;
}

/* ------------------------------------------------------------------
   One neutral treatment for every category circle: soft green tint
   fill, green icon, no border. Never a rainbow of pastels.
   ------------------------------------------------------------------ */
export interface CategoryTint {
  bg: string;
  fg: string;
  wash: string;
}

export function categoryTint(_key?: string, _index?: number): CategoryTint {
  return {
    bg: 'rgb(var(--brand) / 0.1)',
    fg: 'rgb(var(--brand))',
    wash: 'rgb(var(--brand) / 0.06)'
  };
}
