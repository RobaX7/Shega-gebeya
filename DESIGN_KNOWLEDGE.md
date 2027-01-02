# DESIGN_KNOWLEDGE.md

A rulebook distilled from building Shega Gebeya (a React + Vite + Capacitor marketplace, light/dark themed). Written for training another AI builder. Every value below comes from the actual codebase (`src/index.css`, `tailwind.config.js`, `src/components`, `src/pages`); where a value is uncertain it is marked "unsure".

## Table of contents

1. What you actually built (from the real code)
2. What "premium" means
3. How a mobile e-commerce / marketplace app should be designed
4. Mobile web vs website
5. Your own mistakes and limits
6. Premium checklist (40 yes/no questions)

---

# 1. WHAT YOU ACTUALLY BUILT (from the real code)

## 1.1 Design tokens that really exist

### Colors (RGB triplets, themed light / dark)

Light values live in `:root, .theme-light`; dark values in `[data-theme='dark']` in `src/index.css`. Tailwind names are in `tailwind.config.js`.

| Token (CSS) | Tailwind | Light | Dark | Role |
|---|---|---|---|---|
| `--canvas` | `bg-canvas` | 246 245 242 (#F6F5F2) | 11 15 13 (#0B0F0D) | page background |
| `--surface` | `bg-surface` | 255 255 255 | 20 26 23 (#141A17) | cards |
| `--surface-2` | `bg-surface2` | 240 239 234 | 27 34 30 (#1B221E) | inset rows, chips, image bed |
| `--surface-3` | `bg-surface3` | 231 230 224 | 37 46 41 | pressed / tracks |
| `--raised` | `bg-raised` | 255 255 255 | 37 46 41 | control lifted off a track |
| `--fg` | `text-fg` | 17 17 19 | 255 255 255 | primary text |
| `--muted` | `text-muted` | 96 96 104 | 166 174 170 | secondary text (>=6:1) |
| `--faint` | `text-faint` | 112 112 120 | 132 140 135 | tertiary text/icons (>=4.5:1) |
| `--line` | `border-hairline` | 17 17 19 | 255 255 255 | hairlines at alpha |
| `--brand` | `text-accent`/`bg-accent` | 20 122 68 | 47 191 113 | text, icons, accents, active nav |
| `--brand-solid` | `bg-solid` | 20 122 68 | 31 157 87 | button/badge fills |
| `--on-brand` | `text-onbrand` | 255 255 255 | 255 255 255 | label on brand fill |
| `--brand-2` | `bg-brand2` | 12 84 48 | 18 118 66 | wallet card gradient depth |
| `--brand-ink` | `text-brand-ink`? (used inline) | 9 78 44 | 9 78 44 | text on brand-2 |
| `--deal` | `bg-deal`/`text-deal` | 201 106 18 | 255 168 94 | discount badge / deal only |
| `--on-deal` | `text-ondeal` | 255 255 255 | 24 12 2 | label on deal fill |
| `--success` | `text-ok` | 19 110 70 | 72 200 134 | success text |
| `--warning` | `text-warn` | 150 96 10 | 232 178 84 | warning text |
| `--danger` | `text-danger` | 178 48 48 | 240 128 128 | danger text |
| `--info` | `text-info` | 32 94 178 | 128 174 255 | info text |
| `--ok-solid` | `bg-ok-solid` | 19 110 70 | 22 122 74 | success fill |
| `--warn-solid` | `bg-warn-solid` | 150 96 10 | 140 95 20 | warning fill |
| `--danger-solid` | `bg-danger-solid` | 178 48 48 | 152 40 44 | danger fill |
| `--info-solid` | `bg-info-solid` | 32 94 178 | 36 92 160 | info fill |
| `--verified` | `text-verified` | 23 124 192 | 128 174 255 | verified text |
| `--verified-solid` | `bg-verified-solid` | 29 155 240 | 29 155 240 | verified seal fill |
| `--scrim` | `bg-scrim` | 0 0 0 | 0 0 0 | modal veil (never follows --fg) |
| `--ink-card` | `bg-inkcard` | 17 17 19 | 27 34 30 | deliberately dark card/tooltip |
| `--chip` | `bg-chip` | 255 255 255 | 255 255 255 | white glass on artwork |
| `--on-chip` | `text-onchip` | 17 17 19 | 17 17 19 | label on chip |
| `--nav-pill` | (inline) | 20 122 68 | 255 255 255 | bottom-nav capsule fill |
| `--nav-pill-a` | (inline) | 0.12 | 0.10 | capsule alpha |
| `--glow` | (inline) | 31 180 98 | 47 191 113 | page-top wash |
| `--cat-tint-alpha` | (inline) | 0.16 | 0.20 | category chip fills |
| `--status-tint` | (inline) | 0.12 | 0.14 | semantic status card fill |
| `--status-ring` | (inline) | 0.25 | 0.24 | semantic status card ring |
| `--header-h` | (inline) | 56px | 56px | sticky header height |
| `--nav-h` | (inline) | 76px | 76px | bottom nav height |
| `--tint-green/amber/blue/rose/violet/teal/orange/indigo` | (inline) | pastel tints | pastel tints | category circles (now mostly neutral) |

Semantic aliases: `--bg`=canvas, `--card`=surface, `--card-2`=surface-2, `--text`=fg, `--text-2`=muted, `--text-3`=faint, `--on-accent`=on-brand.

Legacy scales (admin only): `brand-50..900` (green), `ink-50..900` (grey). Do not use outside `src/pages/admin/**`.

### Radii

| Name | Value | Use |
|---|---|---|
| Tailwind `rounded` (default) | 4px | rarely |
| `rounded-lg` | 8px | small chips |
| `rounded-xl` | 12px | search field, skeleton |
| `rounded-2xl` | 16px | inputs (`.inp` 14px is separate), modals |
| `rounded-[20px]` / `tile` | 20px | `.card`, tiles, product image |
| `rounded-3xl` | 24px | product card silhouette |
| `rounded-full` | 9999px | buttons, chips, avatars, nav capsule |
| `tile` (config) | 20px | InfoTile |
| `bento` (config) | 28px | sheets top, hero banner |
| `hero` (config) | 34px | large hero |
| `rounded-[22px]` | 22px | empty-state icon chip |
| `rounded-[26px]` | 26px | ChatKickoff |
| `rounded-t-[28px]` | 28px | Sheet top |
| `rounded-[14px]` | 14px | `.inp` form control |

Rule: use 20px for cards/tiles, 14px for inputs, pills for actions. Never mix 12/16/20 on the same screen's cards.

### Spacing

- Screen gutter: 20px (`px-5` / `.gutter`).
- Card padding: `p-4` (16px) default Card, `p-3.5` (14px) product card.
- Section spacing: `mb-3` between head and content; page top `pt-2`/`pt-6`.
- Nav space: `calc(76px + 32px + env(safe-area-inset-bottom))` (`.nav-space`).
- Header height: 56px (`.header-h`), safe-top padding on top.
- Bottom safe area: `env(safe-area-inset-bottom)` with `max(..., 0.5rem)` for `.pb-safe`.
- Rail item width: `clamp(128px, calc((100vw - 64px) / 2.3), 196px)` (`.rail-item`).

### Typography

- Family: `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', 'Noto Sans Ethiopic', system-ui, sans-serif`.
- Sizes used: 30px (page title), 24px (price md), 22px (PDP title), 20px (price sm, empty-state title), 19px (sheet title, segmented), 16px (body lg), 15px (body, buttons md), 14px (small body), 13px (buttons sm, labels), 11.5px (old price), 11px (captions), 10px (tooltips).
- Weights: 400 (body), 500 (titles/cards), 600 (page titles/section heads), 700 (prices).
- Letter spacing: headings `-0.025em` (global `h1,h2,h3`), titles `tracking-tight` (-0.02em), prices `tracking-tighter` (-0.035em).
- Line height: body default ~1.5; titles `leading-[1.1]`; prices `leading-none`.
- Numbers/money: always `tnum` (tabular-nums) + `font-variant-numeric: tabular-nums`; two decimals; `ETB` prefix small muted; cents as superscript for >=1 ETB.
- Mixed scripts: include `Noto Sans Ethiopic` in the stack; never strip emoji from seller titles (render with `break-words` + `line-clamp`).

### Shadows

| Name | Value |
|---|---|
| `soft` | `0 1px 2px rgba(17,17,19,0.04), 0 10px 30px -18px rgba(17,17,19,0.25)` |
| `lift` | `0 2px 6px rgba(17,17,19,0.05), 0 24px 48px -28px rgba(17,17,19,0.35)` |
| `float` | `0 16px 44px -18px rgba(17,17,19,0.35)` |
| `apple` | `0 2px 8px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.02)` |
| `apple-lg` | `0 12px 32px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.04)` |

Rule: cards use `shadow-soft` only; floating surfaces (nav, CTA bar, sheets) use `shadow-float`. No shadow on hairline cards in the calm pass.

### Blur (backdrop-filter)

- `glass`: 24px saturate(1.5)
- `glass-strong`: 28px saturate(1.6)
- `glass-ink`: 18px saturate(1.4)
- `glass-chip`: 12px saturate(1.2)
- `nav-glass`: 24px saturate(1.6) at 92% opacity (solid fallback when unsupported)

### Z-index layers

- 0 base content
- 10 in-card floating controls
- 20 sticky sub-headers / floating bars
- 30 sticky top header (`Header`, `TopBar`)
- 40 bottom nav container + floating bottom CTA bar
- 50 full-screen overlays (MyProducts modals)
- 60 `Sheet`, `PopupNotification`
- 70 `NewChatSheet`, Deals inbox bottom sheet
- 80-85 ChatRoom overlays
- 95 image viewer (ChatDetails, UserProfile)
- 100 `ImageCropper`, `VersionGate` banner, Toast container
- 999 `VersionGate` full screen

### Animation durations / easing

- Easing: `spring` = `cubic-bezier(0.22, 1, 0.36, 1)`; `ios` = `cubic-bezier(0.32, 0.72, 0, 1)`.
- Durations: press 180ms; fade-in 200ms; pop-in 260ms; sheet-in 280ms; nav capsule 300ms; heart-pop 320ms; reaction-chip-in 240ms; reaction-burst 700ms; msg-flash 1200ms; typing-bounce 1200ms (loop); emoji-wiggle 2600ms (loop); shimmer 1400ms (loop); marquee 34s (loop); body theme transition 220ms.
- Reduced motion: all animations/transitions disabled under `prefers-reduced-motion: reduce`.

### Breakpoints

- Single custom breakpoint: `lg` = `min-width: 1024px` OR `(hover: hover) and (pointer: fine) and (min-width: 800px)`. This keeps desktop layout on mouse/trackpad even when zoomed.
- No other custom breakpoints; Tailwind defaults (`sm` 640, `md` 768) used sparingly.
- Mobile-first: base styles are phone; `lg:` adds desktop.

## 1.2 Style in one sentence, then 10 bullets

**One sentence:** A calm, iOS-leaning, token-driven marketplace UI where one green brand color carries every action, orange is only a discount badge, and everything else is ink, two greys, and surface — with a real light and dark mode that share one class vocabulary.

Influences (name them honestly):

- iOS / Apple Human Interface Guidelines: large 30px titles, rounded-full pills, SF Pro stack, safe areas, glass blur chrome, spring easing, haptics on nav press, no decorative icons, text-first hierarchy.
- Material 3 (partial): soft tinted status cards, elevation via hairline + subtle shadow rather than heavy shadows, segmented pill control, bottom sheet with drag handle.
- Bento layouts: 20-28px radius cards, hairline borders, neutral image beds; earlier passes used bento grids but the calm pass flattened them.
- Editorial / calm-product aesthetic (Linear, Things, Arc): one color per role, sentence-case titles, eyebrows removed, no uppercase tracking labels, whitespace over decoration.
- Telegram / WhatsApp: chat thread specifics — 18px bubbles with 5px tail corner, day pills, composer pill with + and round send arrow, typing dots.
- Instagram / TikTok: double-tap heart burst, reaction chips, emoji wiggle, typing indicator, verified seal, stories-like empty chat mark.
- X (Twitter): verified badge as solid blue seal with white check.
- Ethiopian tricolor appears only in the Login hero artwork (third-party-ish brand mark) and is not a UI token.

10 bullets of what the visual language actually is:

1. One brand green (`--brand` for text/icons, `--brand-solid` for fills) drives every CTA, price, active nav, active chip, and focus ring.
2. Orange (`--deal`) is reserved for discount badges and the banner CTA — never a second brand.
3. Surfaces are white cards on a warm off-white canvas in light; very dark green-tinted blacks in dark — never pure black.
4. Cards are 20px radius hairline panels (1px at 6-8% alpha) with `shadow-soft`; no heavy shadows, no borders thicker than 1px.
5. Imagery sits on a neutral `surface-2` bed with `object-contain` (or `cover` for flush square product tiles), never on a colored block.
6. Typography is SF Pro/Inter + Noto Sans Ethiopic, 30px/600 titles down to 11px captions, negative tracking on headings.
7. Chrome is frosted glass (24px blur, 82-92% opacity) with a solid fallback; nav is 92% opaque so nothing reads through.
8. Motion is transform/opacity only, spring easing, 180-320ms; no layout animation; reduced-motion respected.
9. Icons are Lucide, stroke 1.8-2.2, used only for navigation/actions/category circles/menu rows — never decorative on info tiles.
10. Empty/loading/offline states are first-class components (`EmptyState`, `Skeleton`, `SkeletonCard`, `SkeletonRow`).

## 1.3 Component inventory

Reusable components in `src/components` and `src/components/ui`. Rule column = the rule that keeps it consistent.

| Component | File | Purpose | Key props | Consistency rule |
|---|---|---|---|---|
| `Button` | ui/Button.tsx | Pill action | `variant` (accent/primary/secondary/ghost/danger), `size` (sm/md/lg), `full`, `icon`, `iconRight` | Always `rounded-full font-semibold tracking-tight`; variants map to tokens only; disabled = opacity 40 + pointer-events none |
| `Card` | ui/Card.tsx | Hairline panel | `padded` (default true), className | `.card` base (20px, hairline, surface); padding 16px |
| `Sheet` | ui/Sheet.tsx | Bottom sheet | `open`, `onClose`, `title`, `children`, `footer`, `className` | z-[60], 28px top radius, drag handle 1.5x10 rounded-full surface3, height follows `--app-height` |
| `Avatar` | ui/Avatar.tsx | Photo + initials fallback | `src`, `fallbackSrc`, `name`, `email`, `size`, `ring` | Module-level `loadedSources` cache; initials on `bg-accent/10 text-accent`; size-driven font 0.36*size (min 10) |
| `Price` / `QtyStepper` | ui/Price.tsx | Money + quantity | `amount`, `compareAt`, `size` | Two decimals always; >=1 bold green grouped + superscript cents; <1 plain `ETB 0.05`; `tnum` |
| `EmptyState` | ui/EmptyState.tsx | Empty/error/offline | `icon`, `title`, `body`, `action`, `tone` | soft icon chip 64px rounded-[22px]; title 19px/600; body max 34ch |
| `InfoTile` | ui/InfoTile.tsx | Label+value tile | `label`, `value`, `tone`, `onClick` | icon prop accepted but ignored (calm pass); bordered `rounded-tile` |
| `Segmented` | ui/Segmented.tsx | Pill tabs | `items`, `value`, `onChange` | active = `bg-raised text-fg`, track `bg-surface2` |
| `Skeleton` / `SkeletonCard` / `SkeletonRow` | ui/Skeleton.tsx | Loading | `className` | shimmer 1.4s; card matches product silhouette |
| `Screen` / `PageTitle` / `SectionHead` / `TopBar` / `useScrolled` | ui/Screen.tsx | Page shell + titles | `navSpace`, `wide`, `title`, `muted`, `right`, `onBack` | gutter px-5; PageTitle 30px/600 no eyebrow; TopBar 56px glass |
| `ProductImage` | ui/ProductImage.tsx | The product image | `src`, `fallbackSrc`, `icon`, `rounded`, `eager` | 1:1, `object-cover`, shimmer behind, category-icon placeholder, lazy by default |
| `GlassButton` | ui/GlassButton.tsx | Floating circle | `tone` (light/ink) | 44px target, glass or glass-ink |
| `VerifiedBadge` | ui/VerifiedBadge.tsx | Verified seal | `size`, `title` | solid blue seal + white check SVG, never transparent fill |
| `Emoji` / `EmojiText` / `QUICK_REACTIONS` / `EMOJI_SET` | ui/Emoji.tsx | Custom emoji artwork | `char`, `size` | 24 Fluent 3D emoji from `/public/emoji`; fallback to platform glyph |
| `ChatKickoff` | ui/ChatKickoff.tsx | Empty chat mark | `size` | token-built bubbles, not generic icon |
| `ExpandableBio` | ui/ExpandableBio.tsx | Clamped bio | `text`, `limit` | 28 words then Read more |
| `Avatar` | ui/Avatar.tsx | Avatar with fallback | see above | single implementation app-wide |
| `ProductCard` | components/ProductCard.tsx | Product tile | (product) | square flush image, price mt-auto, heart glass circle |
| `Header` | components/Header.tsx | Sticky top bar | `desktopOnly` | shrink-0 wordmark, wallet chip, bell, avatar |
| `BottomNav` | components/BottomNav.tsx | Bottom tab bar | — | measured capsule, nav-glass, hide on PDP/chat |
| `CategoryStrip` | components/CategoryStrip.tsx | Horizontal category row | — | 64px pastel circles, unique icons |
| `DealPanel` | components/DealPanel.tsx | Deal card | — | orange deal token |
| `HScroll` | components/HScroll.tsx | Horizontal scroll rail | — | px-5 + scroll-pl-5, no negative margin |
| `HeroBanner` | home/HeroBanner.tsx | Banner carousel | — | 2:1, 28px radius, native swipe + autoplay |
| `HomeHighlights` | home/HomeHighlights.tsx | Trust strip | — | slim horizontal pill row |
| `Reveal` | home/Reveal.tsx | scroll reveal | — | transform/opacity only |
| `NewChatSheet` | chat/NewChatSheet.tsx | New chat picker | — | z-[70] |
| `ImageCropper` | ui/ImageCropper.tsx | Crop upload | — | z-[100], full screen |
| `OfflineBanner`, `PopupNotification`, `FullScreenLoader`, `VersionGate`, `NotificationBridge`, `BackButtonHandler`, `ScrollToTop` | components/* | shell/infra | — | tokens only |

Rule: one implementation per concept. Never create a second `Avatar`, `Price`, `EmptyState`, or `Sheet`. New screens compose these.

## 1.4 Inconsistencies (file names)

- Hardcoded colors still present (intentional exceptions): `src/pages/Login.tsx` (Google "G" logo fills #EA4335/#4285F4/#34A853/#FBBC05), `src/lib/theme.ts` (theme-color meta + Capacitor status bar hex), `src/lib/image.ts` (canvas pixel sampling), `src/lib/categoryIcons.ts` (token reads only, but uses `rgb(...)`).
- Admin panel `src/pages/admin/**` is deliberately light-only and still uses legacy `brand-*`/`ink-*` scales and `bg-white`/`text-ink-900`; it is scoped with `data-theme="light"` on `AdminLayout`. Not converted; not visually QA'd.
- `src/pages/admin/AdminDisputes.tsx`, `AdminWithdrawals.tsx` use hardcoded `#178a49`/`#eef8f3` instead of tokens.
- Stale duplicate trees in repo: `src/src/`, `src-before-v*/`, `shega-gebeya/` contain old versions with hardcoded colors; they are not part of the build (Vite content is `./src/**`). Do not edit them; they cause grep noise.
- `bg-accent/12` was not in Tailwind's opacity scale and compiled to nothing; replaced with `/15` in `ChatRoom.tsx` (chip). Other `/12` usages may still be dead — unsure which remain.
- Mismatched radii: `rounded-2xl` (16px) inputs vs `.inp` (14px); `rounded-[20px]` cards vs `rounded-3xl` (24px) product card silhouette; empty-state chip 22px. Inconsistent but intentional per component.
- Light/dark layout differences: header logo tile is white in both themes (`bg-onink`/white) by design; heart button is white glass in both themes; banner dots white in both. These are "stays white" exceptions, documented.
- `src/pages/ChatRoom.tsx` composer uses `rounded-[20px]` while standard inputs use 14px; intentional (Telegram-style).
- `src/pages/Profile.tsx.bak`, `Login.tsx.bak`, `Search.tsx.bak`, `PayOrder.tsx.bak` are backup files in src/pages; unclear if referenced. Unsure.

---

# 2. WHAT "PREMIUM" MEANS

## 2.1 Definition (practical, checkable)

Premium is not "looks nice". It is a set of measurable properties: a screen passes premium when a reviewer can verify each signal below without opinion.

25+ concrete signals:

1. Spacing is a multiple of 4px (4/8/12/16/20/24/32); no 5px/7px/13px gaps.
2. One gutter value for the whole app (here 20px) used on every screen.
3. Type scale has <=7 sizes and <=4 weights; no arbitrary `text-[17px]`.
4. One brand color for actions; at most one secondary accent (here orange for discounts only).
5. Neutrals are warm/cool-tinted, not pure #000/#fff; canvas off-white, blacks green-tinted.
6. Contrast: body text >=4.5:1, large text >=3:1, measured not eyeballed.
7. Touch targets >=44x44px (here nav tabs min-h-52px, buttons h-10/12/14).
8. Border radius is from a small set (here 14/20/24/28/34/full); no per-element random radii.
9. Cards use 1px hairline at 6-8% alpha + subtle shadow; no 2px borders, no drop shadows > blur 30px.
10. Imagery has a defined aspect ratio (1:1, 4:5, 2:1) and `object-fit` rule; no distorted images.
11. Every async view has a skeleton that matches the final layout's silhouette.
12. Every empty state has an icon chip, title, body (<=2 lines, ~34ch), and one action.
13. Every error state has a retry action and a human message, not a stack trace.
14. Loading never blocks the whole screen for >300ms without skeleton.
15. Motion durations 150-350ms; easing spring/ios; only transform+opacity animate.
16. `prefers-reduced-motion` disables all animation.
17. Safe areas respected (notch, home indicator, Android gesture bar) via env() insets.
18. Keyboard never covers an input; composer uses `--app-height`/visualViewport.
19. Dark mode is a real theme with its own values, not an inverted filter; both pass contrast.
20. Icons: one set, one stroke weight (1.8-2.2), consistent size within a role.
21. No more than ~1 icon per list row; decorative icons removed from info tiles.
22. Copy is sentence case, short, no "Click here", no ALL-CAPS eyebrows.
23. Money always two decimals, tabular nums, consistent currency placement.
24. Empty/loading states are components, not ad-hoc divs.
25. Focus states visible (4px ring at 12% brand) on all inputs.
26. Press feedback: scale 0.96-0.97, 180ms, transform only.
27. Overscroll/scroll chaining handled (`overscroll-behavior: none` on app screen).
28. No horizontal overflow at 360px and 430px (scrollWidth - clientWidth = 0).
29. Images lazy-load except above-the-fold carousels (eager).
30. Avatars never show broken-image glyph; initials fallback always.

## 2.2 15 things that look cheap / AI-generated, and the fix

1. Rainbow UI (blue/purple/pink/green cards) -> one brand + one accent; neutrals for the rest.
2. Gradient backgrounds on every section -> flat surface + single 120px page-glow that fades to transparent.
3. Drop shadows on cards -> 1px hairline + shadow-soft only; shadow-float only on floating surfaces.
4. Mixed icon sets / filled+outline mixed -> one set (Lucide), one stroke weight.
5. Decorative icons on every tile -> remove; keep icons for navigation/actions/categories.
6. ALL-CAPS letter-spaced eyebrows -> sentence-case 19px/600 section heads, no caption.
7. Emojis in chrome -> remove; keep emoji only as user content.
8. "No image" text in image boxes -> neutral bed + category icon placeholder.
9. Hardcoded colors that break in dark mode -> tokens only; never `bg-white`/`text-black` in app screens.
10. Inverted dark mode (filter) -> real dark token set with measured contrast.
11. Buttons with different radii on one screen -> pills for actions, 14px for inputs, 20px for cards.
12. Clipped prices in narrow grids -> `flex-wrap` price row; struck price drops to next line.
13. Avatar shows broken image -> initials fallback + cached load state.
14. Whole-screen spinner for >300ms -> skeletons matching layout.
15. Keyboard covers composer -> `100dvh` + visualViewport / `--app-height`; sheet height follows visible area.

## 2.3 Premium differs by context

- Marketplace home: dense but airy; imagery first; price prominent; trust strip; one FAB. Conversion > minimalism: show prices and CTAs above the fold.
- Fintech wallet: balance huge (32px+), masked toggle, single primary action (Top up), transactions list with status tints. Trust via clarity, not badges.
- Chat: bubbles, day pills, composer always visible, typing indicator, read receipts. Density medium; whitespace between runs.
- Product page: hero capped (34vh), price block first screen, CTA pinned bottom, trust tiles below price, description last.
- Checkout: single column, sticky pay bar, no distractions, progress implicit, total always visible. Premium here means frictionless, not ornate.

What stays the same across contexts: token set, type scale, radius set, motion, safe areas, contrast, empty/loading states, one brand color.

## 2.4 Real apps considered premium (8) and popular-but-not-premium (4)

Premium (worth copying 3 decisions each):

1. Apple App Store / Apple Music: large titles; frosted glass nav; haptics on tab change.
2. Linear: calm single-color accent; sentence-case; fast, transform-only motion.
3. Things 3: generous whitespace; rounded cards; no decorative icons; serif-less calm.
4. Airbnb: imagery-first cards; consistent 16-20px radius; clear price hierarchy.
5. Stripe Dashboard: tabular money; status tints; generous padding; no rainbow.
6. Telegram: chat bubbles with tails; composer pill; typing dots; day pills.
7. Instagram: double-tap heart; reaction chips; verified seal; skeleton feeds.
8. Revolut: masked balance toggle; single primary CTA; transaction rows with status.

Popular but not premium (and why):

1. AliExpress: rainbow badges, dense clutter, inconsistent radii, heavy shadows.
2. OLX / local classifieds: no type scale, hardcoded colors, broken empty states.
3. Generic AI-generated landing pages: gradients everywhere, decorative icons, ALL-CAPS eyebrows, no real loading states.
4. Early WooCommerce mobile: no dark mode, clipped prices, no skeletons.

## 2.5 Trade-offs

- Premium hurts conversion when minimalism hides price/CTA or removes urgency. Sacrifice: ornament, not clarity. Keep price and primary action above the fold.
- Premium hurts usability when touch targets shrink for aesthetics or when motion delays feedback. Never animate a press; keep press feedback instant (180ms).
- Premium hurts performance when blur/glass/shadows are overused on long lists. Use glass only on chrome, not list rows.
- When not to follow premium rules: admin/internal tools (density > aesthetics), data-heavy tables (information density wins), low-end devices (disable blur), accessibility-first contexts (motion off, larger text).

---

# 3. HOW A MOBILE E-COMMERCE / MARKETPLACE APP SHOULD BE DESIGNED

## Screens

For each: purpose, hierarchy, exact layout, what to remove, edge cases, 5 common mistakes.

### Home
- Purpose: discover + convert in <5s.
- Hierarchy: 1) greeting + search, 2) categories, 3) hero banner, 4) product rails, 5) trust strip, 6) deal of day, 7) seller CTA.
- Layout: 20px gutter; sticky header 56px; search row 44px hairline field; category chips text-only; banner 2:1 radius 28px; rails ~2.3 cards (rail-item clamp); trust strip horizontal pills.
- Remove: sticky search over content; 2x2 trust grid; decorative icons on chips.
- Edge cases: no products -> empty state; slow network -> skeletons; dark mode.
- Mistakes: (1) carousel starts at x=0 with negative margins (fix: px-5 + scroll-pl-5), (2) clipped prices (flex-wrap), (3) card heights unequal (items-stretch + mt-auto price), (4) image letterboxing (cover for flush tiles), (5) FAB under nav (calc nav-h + safe).

### Search and results
- Purpose: find a product fast.
- Hierarchy: 1) search field, 2) filters/segmented, 3) results grid/list, 4) empty state.
- Layout: sticky glass header; 12px-radius search 44px; segmented pill tabs; grid auto-fill minmax(190px,1fr) gap 18px on desktop, 2-col on phone.
- Remove: heavy filter drawer on mobile (use horizontal chips); result count eyebrows.
- Edge cases: no results -> empty state with suggestion; typo -> did-you-mean (unsure if implemented).
- Mistakes: (1) filters hidden behind hamburger, (2) list rows without thumbnail, (3) price not tabular, (4) no skeleton, (5) search field loses focus on submit.

### Category / Browse
- Purpose: browse by category.
- Hierarchy: 1) title "Browse", 2) category circles 64px, 3) results.
- Layout: 20px gutter; circles neutral green 10% + green icon; unique icon per category (exact table then keyword rules, then tag fallback).
- Remove: rotating random icon pool; pastel rainbow circles.
- Edge cases: duplicate/overlapping categories (merge in DB); empty category.
- Mistakes: (1) same category different icon on different screens, (2) grey placeholder grid, (3) no empty state, (4) horizontal scroll without peek, (5) title with eyebrow.

### Product detail
- Purpose: decide and buy.
- Hierarchy: 1) hero image (capped min(34vh,300px)), 2) price + discount, 3) title, 4) seller line, 5) buy bar (heart + Buy now price), 6) info tiles, 7) description.
- Layout: 20px gutter; hero contained, radius 24px, neutral bed; floating bottom bar above nav `bottom: calc(var(--nav-h)+env(safe-area-inset-bottom))`; nav hidden on this route.
- Remove: second z-40 bar overlapping nav; full-bleed hero >50vh; gradient scrims over image.
- Edge cases: no image -> placeholder icon; sold out -> neutral pill + disabled button; long title -> 2-line clamp.
- Mistakes: (1) buy bar under nav, (2) hero clips right edge, (3) tint turns muddy (reject dark/grey extracted colors, fallback brand green), (4) price not first screen, (5) heart not tappable 44px.

### Cart
- Note: this app has no cart; buy flow is product -> Checkout -> Pay. If you add a cart: single column, quantity stepper, remove swipe, total sticky bottom, empty state with "Start shopping".

### Checkout and payment
- Purpose: pay for one product.
- Hierarchy: 1) product summary, 2) price breakdown, 3) payment method, 4) pay CTA.
- Layout: 20px gutter; sticky bottom pay bar z-40; no nav; total always visible.
- Remove: multiple CTAs; distractions; coupon fields unless needed.
- Edge cases: payment failure -> danger tint + retry; network drop -> offline banner.
- Mistakes: (1) pay bar overlaps nav, (2) total hidden, (3) no disabled state during submit, (4) no success confirmation, (5) price mismatch between PDP and checkout.

### Orders and tracking
- Purpose: see status and act (pay, track, support).
- Hierarchy: 1) order code + status pill, 2) product, 3) price paid, 4) actions (Pay/Track/Support/Rate).
- Layout: cards with status tint; order code copyable chip (official accounts only).
- Remove: duplicate wallet balance; verbose timelines unless needed.
- Edge cases: refunded, cancelled, partial; missing product (deleted).
- Mistakes: (1) status color not semantic, (2) order code not copyable, (3) no empty state, (4) loading spinner instead of skeleton, (5) actions overflow on 360px.

### Library of purchased digital goods
- Purpose: access purchased files.
- Hierarchy: 1) thumbnail, 2) title, 3) date + paid amount, 4) status pill, 5) primary action (Get file) + text links (Order/Rate/Support).
- Layout: one hairline card per purchase; 56px radius-14 thumbnail; status text pill only (no colored boxes).
- Remove: blue/cream/tan status boxes; multiple colored action blocks.
- Edge cases: missing file (seller removed) -> amber pill + deadline; 404 thumbnail -> category icon placeholder.
- Mistakes: (1) thumbnail skeleton covers placeholder forever, (2) status as colored box, (3) actions as full-width blocks, (4) no empty state, (5) card under nav.

### Profile and settings
- Purpose: identity + wallet + menu + appearance.
- Hierarchy: 1) avatar + name + @username, 2) wallet card (gradient), 3) stats (Orders/Saved/Reviews), 4) menu rows, 5) account details, 6) settings (appearance last).
- Layout: 20px gutter; avatar with camera badge; menu rows monochrome ink icon + label + chevron with hairline dividers.
- Remove: duplicate wallet balance (3 places -> 2: header chip + card); decorative tinted circles on menu rows; default shopping-bag avatar.
- Edge cases: no avatar -> initials; no username -> "Claim username" link.
- Mistakes: (1) wallet shown 3 times, (2) menu with colored icons, (3) appearance at top, (4) no fallback avatar, (5) stats with icons.

### Wallet
- Purpose: balance + top up + history.
- Hierarchy: 1) balance (large, masked toggle), 2) Top up CTA, 3) activity list with status tints.
- Layout: gradient card `brand -> brand-2`; activity rows `bg-info/12` or `bg-accent/12`.
- Remove: multiple balance displays; rainbow status.
- Edge cases: zero balance; pending top-up; failed transaction.
- Mistakes: (1) balance not maskable, (2) no pending state, (3) transaction row too dense, (4) no empty state, (5) currency not tabular.

### Login / signup / onboarding
- Purpose: authenticate with minimal friction.
- Hierarchy: 1) brand hero, 2) Google sign-in (primary), 3) email/password form, 4) terms.
- Layout: desktop split (hero left 54%, form right); mobile full form; logo + tagline.
- Remove: third-party brand marks recolored; heavy gradients on mobile.
- Edge cases: loading state on button; error messages inline; keyboard insets.
- Mistakes: (1) button not disabled while submitting, (2) errors as alerts/toasts only, (3) form fields <44px, (4) no password visibility toggle (unsure), (5) legal links missing.

### Notifications
- Purpose: inbox of events.
- Hierarchy: 1) title, 2) list rows (icon + title + body + time), 3) empty state.
- Layout: rows on surface; unread = brand dot; mark all read action.
- Remove: colored icon backgrounds per type (use monochrome + status dot).
- Edge cases: empty; all read.
- Mistakes: (1) no empty state, (2) unread not distinguishable, (3) swipe actions missing, (4) timestamps inconsistent, (5) no grouping by day (optional).

### Chat list (Deals inbox)
- Purpose: open a conversation.
- Hierarchy: 1) title "Deals" + compose icon, 2) search field 36px, 3) segmented (All/Unread), 4) rows: avatar 52px + name 16px/600 + 2-line grey preview + time + unread count.
- Layout: no card container; rows on canvas; hairline divider starting 72px in; swipe actions (mute/delete/pin/read); long-press menu.
- Remove: three-dot button per row; floating compose FAB (moved to header icon); card shadow.
- Edge cases: empty -> ChatKickoff + "Start a chat"; group/channel avatars (people glyph / megaphone).
- Mistakes: (1) rows in cards (too heavy), (2) no swipe actions, (3) unread count not brand, (4) no empty state, (5) avatar initials not cached (flicker).

### Chat thread
- Purpose: converse + act on deal.
- Hierarchy: 1) top bar (back, avatar+name, info), 2) messages (bubbles, day pills, typing), 3) escrow card pinned above composer, 4) composer.
- Layout: app-screen fixed inset-0 z-50; bubbles 18px radius, 5px tail on last of run, green sent / surface-2 received, max 75% width, 8px between runs, 2px within run; day pills centered small; composer pill with + left, emoji, textarea auto-grow (5 lines then scroll), round green send only when text present.
- Remove: wallpaper/colored header; duplicate escrow per message.
- Edge cases: keyboard cover (100dvh + safe area); long press message menu; reply/quote; reactions.
- Mistakes: (1) composer scrolls away, (2) escrow card overlaps messages, (3) bubbles 100% width, (4) no typing indicator, (5) no day separators.

### Group and channel details
- Purpose: members, settings, media.
- Layout: header with avatar + name + member count; member list with avatars; actions (mute, leave, add).
- Edge cases: admin vs member permissions; large member lists (virtualize).
- Mistakes: unsure (not deeply implemented in this app).

### Offers and deal flow
- Purpose: propose/accept/counter an offer; escrow.
- Layout: escrow card above composer; offer amount prominent; accept/counter/reject buttons; status tints.
- Edge cases: expired offer; insufficient balance; dispute.
- Mistakes: (1) offer card scrolls away, (2) no expiry, (3) ambiguous accept/reject, (4) money not tabular, (5) no confirmation.

### Empty / error / offline / loading states
- Empty: `EmptyState` component (icon chip 64px, title 19px, body max 34ch, one action).
- Error: same component tone danger + retry.
- Offline: banner at top; queue actions.
- Loading: skeletons matching silhouette; never full-screen spinner >300ms.
- Mistakes: skeleton wrong shape; spinner forever; no retry; generic "Something went wrong".

## 3. Navigation structure

- Bottom nav: 5 tabs max (here Home, Browse/Search, Deals, Orders?, Profile). Actually app has Home, Categories, Search, Deals, Profile? Check. Rule: 3-5 tabs, icon + label, active capsule measured. Hide on PDP, chat thread, checkout. One FAB per screen max (compose), positioned `bottom: calc(var(--nav-h)+16px+safe)`.
- Depth: push screens stack; back via chevron + swipe-back on iOS (unsure if implemented). Modals as bottom sheets.
- Gestures: swipe to go back (iOS), swipe actions on list rows, long-press for menus, pull-to-refresh (unsure).
- Back behavior: never lose form data; confirm discard if dirty.

## 3.2 Typography system (complete)

Type scale (px): 30 (page title, 600), 24 (price md, 700), 22 (PDP title, 600), 20 (price sm / empty title, 600/700), 19 (sheet title / segmented, 600), 16 (body lg, 400), 15 (body / button md, 400/600), 14 (small body, 400), 13 (button sm / label, 600), 11.5 (old price, 400), 11 (caption, 500), 10 (tooltip, 600).

Weights: 400 body, 500 card titles, 600 page/section titles, 700 prices.

Line heights: titles 1.1, body 1.5, prices 1.0.

Letter spacing: headings -0.025em; titles -0.02em (tight); prices -0.035em (tighter).

Numbers/money: `tnum`; two decimals; `ETB` small muted; cents superscript 0.42em for >=1 ETB; plain `ETB 0.05` for <1.

Mixed scripts: include `Noto Sans Ethiopic`; test Amharic line breaks; never strip emoji from seller content; use `break-words` + `line-clamp`.

## 3.3 Color system

- Choose one brand hue (here green #147A44-ish). Build tints: brand at 10% for icon tiles, 12-16% for status cards. Build a solid variant (darker) for fills so white labels pass (or accept 3.5:1 if brand requires).
- Semantic colors: success/warning/danger/info, each with text + solid fill + soft tint. Never reuse brand for success.
- Light/dark: dark is not inverted; define separate canvas/surface/text values; brand lightens for text, solid stays deeper for fills.
- Contrast: text on canvas >=4.5:1; text on fills >=3:1 (AA large) ideally 4.5.
- Avoid rainbow: color carries role, not decoration. Category circles neutral (single tint). Status uses semantic tints only.

## 3.4 Spacing, grid, layout

- Margins: 20px horizontal gutter on all screens.
- Gutters between cards: 12-18px (product grid 18px desktop, 12px phone? here gap 18px desktop).
- Card padding: 16px default, 14px product card.
- Vertical rhythm: section head mb-3; page top pt-2/pt-6; nav-space bottom.
- Safe areas: pt-safe (max(safe-top, 0.5rem)), pb-safe (max(safe-bottom, 0.5rem)).
- Thumb zones: primary actions in bottom third; destructive in sheets; nav at bottom.

## 3.5 Imagery

- Aspect ratios: product tile 1:1; PDP hero max 34vh (contain); banner 2:1; avatar circle.
- Cropping: flush square tiles use `object-cover`; small thumbnails use `object-contain` on neutral bed.
- Backdrops: neutral `surface-2`, never colored.
- Placeholders: category icon on neutral bed + shimmer while loading; never "No image" text.
- Logos vs photos: logos on white tile with hairline ring (stays white in both themes); photos follow image rules.
- Upload cropper: full-screen, auto first crop, validation (image only, <=10MB), resize to 256x256 WebP, content-hashed filename, lazy signing.

## 3.6 Icons

- Use when: navigation, actions (heart/share/search/camera/mic/back/send/plus), category circles, menu row leading icon.
- Don't use when: info tiles, status pills, filter chips, trust strip items, profile stat tiles (calm pass).
- Count: <=1 per list row; nav 1 per tab.
- Style: Lucide, stroke 1.8-2.2, one set only.
- Size: nav 20-22px, row leading 18-20px, button inline 15-17px, category circle 24-28px.

## 3.7 Motion and haptics

- Which interactions: press (scale 0.96-0.97, 180ms), sheet in (translateY 24px + fade, 280ms spring), pop-in (scale 0.9->1, 260ms), heart-pop (1.35 then back, 320ms), reaction burst (700ms), nav capsule (transform+width, 300ms), fade (200ms).
- Must never animate: layout (width/height/top/left), color on press, scroll position (use native), price changes.
- Reduced motion: disable all.
- Haptics: light impact on nav press, medium on success, error on failure (via @capacitor/haptics with browser fallback).

## 3.8 Copywriting

- Tone: calm, direct, sentence case, no hype, no ALL-CAPS.
- Button labels: verb + object ("Buy now · 120 ETB", "Top up", "Get file", "Send"). Avoid "Click here", "Submit".
- Empty states: title + one-line body + one action. "No orders yet" + "When you buy something it shows up here."
- Errors: human message + retry. "Couldn't load products. Try again."
- Prices: "ETB 1,234.50"; masked balance "••••".
- Currency: always ETB, two decimals, tabular nums.

## 3.9 Trust and conversion

- No fake badges. Use real signals: verified seal (only for verified accounts), escrow card, clear refund/dispute policy text, real seller info, order codes, delivery estimates.
- Escrow/protection messaging belongs on PDP (trust tiles below price) and checkout (payment protection line), not as a banner on home.
- Show seller name + rating + reviews count; never invent numbers.
- Order codes copyable (official accounts can open admin lookup).
- Transparent pricing: no hidden fees; total always visible.

## 3.10 Accessibility

- Touch targets >=44x44px (here 44-52).
- Contrast >=4.5:1 body, >=3:1 large text/UI.
- Text scaling: respect system font size (don't disable zoom); test at 200%.
- Reduced motion: disable animations.
- Screen readers: aria-label on icon buttons, role="dialog" on sheets, aria-pressed on segmented.
- Focus: visible ring on inputs (4px brand at 12%).
- Color not sole indicator: status has icon/text too.

## 3.11 Performance as design

- Skeletons matching final silhouette; shimmer 1.4s.
- Perceived speed: render shell immediately, stream data; optimistic updates for likes/saves.
- Image strategy: lazy by default, eager for carousels/first cards; sign R2 keys once; cache decoded avatars; WebP; 256px avatar.
- List virtualization: for long lists (members, transactions) — unsure if implemented (react-window not in deps; likely not).
- Code splitting: Vite manual chunks (unsure); main bundle ~1.38MB.

---

# 4. MOBILE WEB VS WEBSITE

## 4.1 Design changes: desktop website vs Capacitor phone app

- Layout: phone single column 360-430px; desktop multi-column (Home hero + sidebar, PDP gallery left + info right, checkout two-column).
- Navigation: phone bottom tab bar; desktop top nav or sidebar; no bottom nav on lg.
- Density: desktop can be denser (more columns, smaller cards 190px min); phone cards larger touch targets.
- Hover: desktop has hover states (brightness, translate-y) and cursor pointers; phone uses :active + haptics; never rely on hover for essential info.
- Breakpoints: lg at 1024px or (hover+fine pointer + >=800px). Below lg = mobile layout even on tablet (intentional: touch-first).
- Safe areas: only on native/webview; desktop ignores insets.

## 4.2 Responsive web rules for marketplace (tablet + desktop)

- Home: hero banner wider; category row wraps; product grid auto-fill minmax(190px,1fr) gap 18px; trust strip horizontal scroll or 4-col.
- Product detail: two-column (gallery left with vertical thumbnail rail, info right); buy bar inline (not floating bottom) on desktop; nav hidden.
- Checkout: two-column (summary left, payment right) or single centered max-w-3xl; pay button inline bottom.
- Max content width: 1180px centered on desktop (Screen `wide`).

## 4.3 Web-wrapped app (Capacitor) feel native vs giveaway

Native feel: safe areas, no browser chrome, status bar themed, overscroll none, haptics, keyboard insets, splash, no text selection on chrome, `-webkit-tap-highlight-color: transparent`, `text-size-adjust: 100%`.

Gives it away: (1) browser scroll bounce / address bar, (2) no haptics, (3) keyboard not resizing (fix: 100dvh + visualViewport), (4) tap highlight blue, (5) text selectable on buttons, (6) no safe-area padding, (7) status bar wrong color, (8) slow first paint. Fixes listed above are in `src/index.css` and `src/lib/viewport.ts`.

---

# 5. YOUR OWN MISTAKES AND LIMITS

## 5.1 Mistakes as general lessons

1. Image cropping: earlier "never crop" rule letterboxed photos on tinted bands; reversed for flush square tiles (cover). Lesson: match object-fit to the container shape; document the exception.
2. Carousel padding: `-mx-5 px-5` negative margins pushed scroll container past page edge; caused misalignment. Lesson: container owns gutter as padding + scroll-padding-left; never negative margins on scroll containers.
3. Theme handling: used `bg-accent` (text accent, pale in dark) for fills, making white labels unreadable in dark; used `bg-fg` (ink) as surface, which inverted in dark. Lesson: split role from color — `--brand` for text, `--brand-solid` for fills; `--ink-card` for dark cards; `--scrim` for veil (never follows fg).
4. Keyboard/viewport: `100vh` included browser chrome; sheets covered by keyboard. Lesson: use `100dvh` + `--app-height` from visualViewport; sheet height follows visible area.
5. Avatar loading: avatar reset to initials on unmount; broken image glyph shown. Lesson: module-level load cache; initials only while never-loaded/empty/failed; preload on auth.
6. Chat state: escrow card duplicated per message and scrolled away; composer not pinned. Lesson: pin action cards above composer; one instance; keyboard-aware composer.
7. Money flows: prices clipped in narrow grids; "0 with tiny 05" for sub-1 amounts. Lesson: flex-wrap price row; special-case <1 ETB; tabular nums always.
8. Hardcoded colors: two color systems coexisted -> invisible text in one theme. Lesson: tokens only in app screens; grep for hex/fixed-palette in CI.
9. Category icons: random pool assignment made Education get cutlery. Lesson: exact name table first, then ordered keyword rules, then neutral fallback; never index-based.
10. Status colors as boxes: blue/cream/tan boxes looked noisy. Lesson: one small text pill per status; semantic tints only.
11. Duplicate components: multiple avatars/prices. Lesson: one implementation per concept; compose.
12. Missing thumbnails: skeleton covered placeholder forever. Lesson: render skeleton only while an actual image is loading; placeholder shows when no image.
13. Header wordmark squeezed to zero by flex. Lesson: `shrink-0` + `whitespace-nowrap` on brand; hide secondary text below 390px instead of squeezing.

## 5.2 General rules that prevent them

- Do: tokens only in app screens. Don't: hex/rgb/fixed-palette classes outside admin.
- Do: split fill vs text color tokens. Don't: reuse text accent as fill.
- Do: `shrink-0` brand marks. Don't: let flex children squeeze the wordmark.
- Do: skeletons matching silhouette. Don't: full-screen spinners or skeletons over placeholders.
- Do: `100dvh` + visualViewport. Don't: `100vh` for app screens.
- Do: exact icon table + keyword rules + neutral fallback. Don't: random/index-based assignment.
- Do: one component per concept. Don't: fork `Avatar`/`Price`.
- Do: `flex-wrap` price rows. Don't: assume width for prices.

## 5.3 What I struggle with / tend to produce generic

- I tend to add decorative icons to every tile unless explicitly told "text only, no decorative icons".
- I tend to use gradients and shadows to signal premium unless told "flat surfaces, hairlines, one brand color".
- I tend to produce ALL-CAPS eyebrows and captions unless told "sentence case only, no eyebrows".
- I tend to mix multiple accent colors unless told "one brand color; orange only for discounts".
- I tend to create duplicate components instead of reusing unless told "one implementation per concept".
- I tend to leave loading states as spinners unless told "skeletons matching silhouette".
- Instruction that helps: "calm product, not a generator: text first, one color per role, remove decorative icons, no gradients except page-glow, no shadows except soft/float."

## 5.4 Model prompt template for best work

```
You are designing a mobile-first marketplace app. Follow these rules strictly:

1. Tokens only: use --brand/--accent/--surface/--fg/--muted/--faint/--line etc. No hex, no fixed Tailwind palette (slate/gray/red/amber/blue/green/black/white) in app screens. Light and dark share one class vocabulary.
2. One brand color for all actions; at most one secondary accent (orange) for discounts only. Everything else is ink + two greys + surface.
3. Calm product, not a generator: text first. No decorative icons on info tiles, status pills, filter chips, trust strip, stat tiles. Keep icons for navigation, actions, category circles, menu rows. One Lucide set, stroke 1.8-2.2.
4. No ALL-CAPS eyebrows or captions. Sentence-case titles only: page title 30px/600, section head 19px/600.
5. Flat surfaces: 20px radius cards, 1px hairline at 6-8% alpha, shadow-soft only. No gradients except a 120px page-glow fading to transparent. No shadows on cards in lists.
6. Radius set: 14px inputs, 20px cards/tiles, 24px product cards, 28px sheets/banners, full pills. Never mix.
7. Spacing: 20px gutter everywhere; card padding 16px (14px product); nav-space bottom.
8. Imagery: neutral surface-2 bed; object-contain for thumbnails, object-cover for flush square tiles; category-icon placeholder; shimmer while loading (never skeleton over placeholder).
9. Money: two decimals, tabular nums, ETB prefix small muted, cents superscript; flex-wrap price row; sub-1 amounts render as "ETB 0.05".
10. States: EmptyState (icon chip + title + body <=34ch + one action), Skeleton matching silhouette, error with retry, offline banner.
11. Motion: transform/opacity only, 180-320ms, spring/ios easing, reduced-motion respected. Press scale 0.96-0.97.
12. Safe areas, 44px+ touch targets, 4.5:1 contrast, 100dvh + visualViewport for keyboards.
13. One implementation per concept (Avatar, Price, EmptyState, Sheet). Compose, don't fork.
14. Dark mode is a real theme with measured contrast; never an inverted filter.

Output: production-ready React + Tailwind code, tokens only, with loading/empty/error states.
```

---

# 6. PREMIUM CHECKLIST (40 yes/no)

1. Is there exactly one brand color used for actions? 
2. Is there at most one secondary accent, used only for discounts/badges?
3. Are all app-screen colors tokens (no hex/fixed palette)?
4. Does light and dark mode both pass 4.5:1 for body text?
5. Is the type scale <=7 sizes and <=4 weights?
6. Are headings sentence case with no ALL-CAPS eyebrows?
7. Is there one gutter value (20px) on every screen?
8. Are card radii from the defined set only?
9. Do cards use 1px hairline + subtle shadow (no heavy shadows)?
10. Are touch targets >=44x44px?
11. Are safe areas respected (notch, home indicator, gesture bar)?
12. Does the keyboard never cover an input/composer?
13. Is 100dvh/visualViewport used instead of 100vh?
14. Are skeletons present and matching final layout?
15. Does every empty state have icon chip + title + body + one action?
16. Does every error state have a retry?
17. Is there no full-screen spinner for >300ms?
18. Are images lazy-loaded except above-the-fold?
19. Do images have defined aspect ratios and object-fit rules?
20. Are missing images a neutral placeholder + icon (never "No image" text)?
21. Is there one icon set with consistent stroke weight?
22. Are decorative icons removed from info tiles/stat tiles?
23. Are motion durations 150-350ms with spring/ios easing?
24. Do only transform/opacity animate (no layout)?
25. Is prefers-reduced-motion respected?
26. Are numbers/money tabular with two decimals?
27. Are prices not clipped in narrow grids (flex-wrap)?
28. Are avatars fallback to initials (no broken image)?
29. Is the brand wordmark shrink-0 (not squeezable)?
30. Is there at most one FAB per screen, clear of nav?
31. Is the bottom nav hidden on PDP/chat/checkout?
32. Is escrow/protection messaging present on PDP and checkout (not home)?
33. Are there no fake badges/counts?
34. Is overscroll-behavior handled?
35. Is there no horizontal overflow at 360px/430px?
36. Are focus rings visible on inputs?
37. Is press feedback transform-only, 180ms?
38. Are long lists virtualized (or noted as not)?
39. Is dark mode a real theme, not an inverted filter?
40. Is there one implementation per concept (no duplicate Avatar/Price/Sheet)?

---

File path: `/workspace/chats/364a9931ea6c19dbe679f8b1/DESIGN_KNOWLEDGE.md` (project root). Word count printed by the agent after creation.