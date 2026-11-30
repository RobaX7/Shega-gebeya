# Shega Gebeya — UI redesign notes

Last updated: 2026-11-30 (visual-bug fix pass)

---

## 1. Root cause and the fix

The redesign shipped with **two colour systems living side by side**: the token layer
(`--canvas`, `--surface`, `--fg`, …) and leftover hardcoded colours (`text-[#0f172a]`,
`bg-white`, `bg-amber-50`, `text-ink-900`, green gradients). Text and surfaces from the
two systems got mixed, so anything that painted a token surface with a hardcoded ink
colour (or the reverse) turned invisible in one theme.

This pass removes the second system from every customer-facing screen:

* **No hex/rgb literals** remain in customer UI components. The only exceptions are
  deliberate, documented ones: the Google "G" logo paths in `Login.tsx` (third-party
  brand mark) and `src/lib/theme.ts` (the native `theme-color` meta and Capacitor
  status-bar colour must be literal hex).
* **No Tailwind fixed-palette classes** (`slate/gray/red/amber/blue/green/black/white`)
  remain outside `src/pages/admin/**`.
* **No legacy `brand-*` / `ink-*` scales** are used outside the admin panel.

### Token map

Every value below resolves differently in light and dark. Screens use the Tailwind
names; the CSS aliases exist so both vocabularies resolve to the same theme.

| Purpose | CSS var | Tailwind | Alias |
| --- | --- | --- | --- |
| Page background | `--canvas` | `bg-canvas` | `--bg` |
| Card surface | `--surface` | `bg-surface` | `--card` |
| Inset / chips / tracks | `--surface-2`, `--surface-3` | `bg-surface2`, `bg-surface3` | `--card-2` |
| Primary text | `--fg` | `text-fg` | `--text` |
| Secondary text | `--muted` | `text-muted` | `--text-2` |
| Tertiary text / icons | `--faint` | `text-faint` | `--text-3` |
| Brand fill | `--brand` | `bg-accent`, `text-accent` | — |
| Text on brand fill | `--on-brand` | `text-onbrand` | `--on-accent` |
| Text on dark glass chrome | `--on-ink` | `text-onink` | — |
| Success / warning / danger / info | `--success`, `--warning`, `--danger`, `--info` | `ok`, `warn`, `danger`, `info` | — |
| Nav height | `--nav-h` (76px) | — | `.nav-space` |

Semantic status blocks are built as **soft tints**: `bg-ok/12 text-ok ring-1 ring-ok/25`
(and the same shape for `warn`, `danger`, `info`). 12–16 % tint plus the matching text
colour reads correctly on both canvases and replaced every `bg-amber-50` / `bg-blue-50` /
`bg-red-50` block.

### Contrast

`--muted` and `--faint` were darkened (light) and lightened (dark) so both clear 4.5:1
on `--canvas`:

* light `--muted` `#606068`, `--faint` `#707078`
* dark `--muted` `#A8A8B0`, `--faint` `#82828A`

An automated in-browser contrast audit (every text node vs. its nearest opaque
background) was run on Home, Browse, Search, Login and About at 360 px in both themes;
it now reports **zero** pairs under 4.5:1 (3:1 for large text).

### One theme, applied at the root

`html[data-theme]` is set by the inline script in `index.html` before first paint and
re-applied by `initTheme()` in `src/main.tsx`. Resolution is manual choice (`sg_theme` =
`light` / `dark`) over system (`prefers-color-scheme`). No page sets its own theme.
The admin panel keeps its own light design and is now scoped with `data-theme="light"`
on `AdminLayout` so token-based shared chrome can never render dark inside it.

---

## 2. Bug-by-bug

### Header

* **"Gebeya" wordmark invisible on light.** The lockup was a `min-w-0` flex child, so on
  360 px the wallet chip, bell and avatar squeezed the wordmark to zero width. It is now
  `shrink-0` + `whitespace-nowrap`, and the `ETB` suffix hides below 390 px instead of
  eating the label's space.
* **Logo tile.** The logo art is painted on white, so it now sits on a `bg-surface` tile
  with a hairline ring — intentional in both themes, no white slab on dark.
* **Broken avatar.** New `src/components/ui/Avatar.tsx`: renders the image, and on
  `onError` (or a missing URL) falls back to the person's initial on `bg-accent/12` in
  `text-accent`. Used in Header, Profile, Deals inbox, chat header/members, new-chat
  results and product reviews.
* **Wallet glyph on brand fill** now uses `text-onbrand`.

### Deals / chat

* Chat names, previews, timestamps and counts all use `text-fg` / `text-muted` /
  `text-faint` / `text-accent` — no more `#0f172a` on a dark surface.
* Search field, filter tabs and chips rebuilt on `bg-surface`, `bg-surface2`,
  `ring-hairline`, `text-fg`; the active filter is solid `bg-accent text-onbrand`.
* The **black gradient scrim above the bottom nav is gone** (`BottomNav`).
* **One floating action per screen.** The nav's circular Deals shortcut is hidden while
  you are on `/deals`, leaving only the compose FAB; the FAB is positioned at
  `bottom: calc(var(--nav-h) + 16px + env(safe-area-inset-bottom))`, clear of the pill
  and of the last row.
* The chat list card, action sheet and avatar tints are token-based; the "Say hello 👋"
  chrome emoji is gone.

### Library / My products

* Titles, prices, dates and the **Order / Rate / Support** row were `text-ink-900` on
  `bg-surface` (invisible in dark). All tokenised; the price uses `text-accent`.
* Status blocks rebuilt as soft tints: ready/delivered = `ok`, processing = `info`,
  refunded = `danger`, seller-removed-file = `warn`. The warning card is a flat tinted
  panel with a ring — no gradient smear, no stacking shadows.
* Page uses `.nav-space`, so the last card clears the nav.

### Browse / categories

* `src/lib/categoryIcons.ts`: one Lucide set (weight 2), keyword-matched per category
  name (TikTok → Clapperboard, Telegram → Send, Electronics → Monitor, Gaming →
  Gamepad2, Design → Palette, Education → GraduationCap, Fashion → Shirt, AI → Cpu,
  Gift cards → Gift, …). Categories with no keyword match get a deterministic icon from
  the pool, and the allocator guarantees **no repeats within a screen** (verified: 15
  distinct categories → 15 distinct icons).
* Every chip is the same round `bg-accent/10 text-accent` tile. The two categories that
  rendered custom glowing images now use the same treatment as the rest.
* Bottom spacing comes from `.nav-space` (nav height + safe area), so the last row is
  never hidden.

### Home

* The fixed, fade-in compact search is replaced by a **sticky bar in normal flow** that
  only pins while you scroll **up**. Scrolling down slides it under the header, so it can
  never sit on top of "Design & Video" / "See all". (Verified: top → in flow at y=150;
  scrolling down → translated −130 %, hidden behind the header; scrolling up → pinned at
  56 px under the header.)
* It is hidden on ≥lg, where the header already has a search field.
* Product images: no overlay, no blur, no gradient mask. The image well is a soft
  `bg-accent/[0.07]` backdrop; images keep `object-cover` in a fixed 4:5 frame. The
  discount badge is `bg-fg/90 text-canvas`, the sold-out veil a plain `bg-canvas/55`.
* Product card **Buy** is now the brand action: `bg-accent text-onbrand`
  (disabled → `bg-surface2 text-muted`).
* Category chips, deal card, trust tiles and CTAs all use tokens; `Start selling` /
  `Refresh` use `text-onbrand`.

### Bottom nav

* `.nav-glass` = `rgb(var(--surface) / 0.88)` + `backdrop-filter: blur(30px)
  saturate(1.8)`, with a `@supports not (backdrop-filter)` fallback to the solid
  surface token for low-end Android webviews.
* Active tab `bg-surface2 text-accent`, inactive `text-muted` (was `text-faint`, under
  4.5:1 in light).
* Deals badge is `bg-danger text-canvas` — the only pairing that keeps the number
  readable on both a dark red (light theme) and a light red (dark theme) fill.
* Every scrollable page (Home, Browse, Search, Orders, Order detail, Notifications,
  Favourites, Profile, Library, Wallet, Deals, About, Become seller, Seller dashboard)
  uses `.nav-space` = `--nav-h + 20px + env(safe-area-inset-bottom)`.

### Profile

* Wallet balance appeared three times. The duplicate stat tile is removed; the stats row
  is now two tiles (Orders, Saved). The header chip and the balance card remain.
* Avatar uses the shared `Avatar` with fallback; the camera veil is `bg-fg/35
  text-canvas`.

### Typography / emoji

* No emojis in chrome: the About feature list uses Lucide icon tiles instead of 🇪🇹 🌍 🔒 ⚡,
  and the chat greeting emoji is gone. The emoji picker in `ChatRoom` stays — that is
  user content, not chrome.
* Seller-written product titles are no longer stripped of emoji; they are rendered as
  plain text inside `line-clamp-2` with `break-words`, so a title can truncate with an
  ellipsis but can never push the layout.

### Everything else checked

* `OrderDetails`: info/badge/status blocks moved to `ok`/`info`/`warn`/`danger` soft tints;
  `text-gray-800`/`900` → `text-fg`; modal scrim `bg-fg/45`.
* `Wallet`: balance card and top-up card use `bg-accent text-onbrand` with
  `text-onbrand/70` labels; activity rows `bg-info/12` / `bg-accent/12`; status colours
  tokenised.
* `SellerDashboard`: hero `bg-accent`, status pills and product badges tokenised, chart
  bars `bg-accent`, tooltip `bg-fg text-canvas`.
* `PayOrder`: brand scale → `accent`, `ink-*` → tokens, alerts → `warn`/`danger` tints.
* `Checkout`, `Search`, `Orders`, `Notifications`, `Favorites`, `Login`, `SecureReader`,
  `PayOrder`, legal pages: no fixed-palette or hex colours left; `Checkout`'s pay bar and
  `ProductDetails`' buy bar were checked for overlap (see below).
* `ProductDetails`: the buy bar used to be a second `z-40` bar at `bottom-0`, directly on
  top of the floating nav. It now floats **above** the pill
  (`bottom: calc(var(--nav-h) + env(safe-area-inset-bottom))`) as a matching rounded
  glass bar, and the page reserves 104 px + nav height of bottom space.
* `About`, `BecomeSeller`, `UploadProduct` (seller) tokenised as well; `UploadProduct`'s
  toggle knob and track use `after:bg-surface` / `bg-surface3` / `peer-checked:bg-accent`.
* Removed the eight unreachable legacy landing components that still held hardcoded
  colours and were no longer imported anywhere: `home/HomeHero.tsx`,
  `home/HeroScene.tsx`, `home/Marquee.tsx`, `MobileHero.tsx`, `DesktopHero.tsx`,
  `MobileCategories.tsx`, `TrustStrip.tsx`, `ProductRail.tsx`. They are in git history if
  you ever want the 3D hero back. `three` is still installed but nothing imports it.

---

## 3. Verification

Run after the last change:

* `./node_modules/.bin/tsc --noEmit` → exit 0
* `./node_modules/.bin/vite build` → exit 0 (index ~1.38 MB, 390 kB gzip; the >500 kB
  chunk warning is pre-existing)
* Dev server on 3000, served through the cloud preview hostname.
* Home rendered in the browser at **360 × 860** and **430 × 860**, **light and dark**:
  no horizontal overflow (`scrollWidth − clientWidth = 0` in all four), body
  `rgb(246,245,242)` / `rgb(11,11,12)`, text `rgb(17,17,19)` / `rgb(245,245,247)`.
* Bottom nav measured at 360: 64 px tall, 708–772 in a 780 px viewport; lowest content
  684 → 24 px clearance, nothing hidden.
* Nav computed style: `backdrop-filter: blur(30px) saturate(1.8)`,
  `background: rgba(20,20,22,0.88)` (dark).
* Sticky search: hidden while scrolling down, pinned at 56 px when scrolling up.
* Automated contrast audit (Home, Browse, Search, Login, About × light/dark): 0 failures.
* Category icon allocator: unit-checked via esbuild + node — 15 categories → 15 unique,
  sensible icons.

### Not verified (no credentials in this environment)

`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are placeholders here, so no account
exists and every `/deals`, `/chat`, `/orders`, `/checkout`, `/my-products`, `/profile`,
`/wallet`, `/favorites`, `/notifications`, `/seller/*` route redirects to `/login`.
Those screens were fixed and reviewed from source (and type-checked), but their list
rows, status cards and modals have **not** been rendered against real data in this pass.
Please open them once on a real account. Capacitor status bar, keyboard insets and
haptics still need a device; nothing here changes that.

---

## 4. Files touched in this pass

Design system: `src/index.css`, `tailwind.config.js`.

New: `src/components/ui/Avatar.tsx`, `src/lib/categoryIcons.ts`.

Shell: `src/components/Header.tsx`, `BottomNav.tsx`, `ProductCard.tsx`,
`CategoryStrip.tsx`, `DealPanel.tsx`, `HScroll.tsx`, `PopupNotification.tsx`,
`VersionGate.tsx`, `FullScreenLoader.tsx`, `ui/Button.tsx`, `ui/Sheet.tsx`,
`ui/GlassButton.tsx`, `chat/NewChatSheet.tsx`, `context/ToastContext.tsx`.

Screens: `Home`, `Categories`, `Search`, `ProductDetails`, `Checkout`, `PayOrder`,
`Wallet`, `Orders`, `OrderDetails`, `Notifications`, `Favorites`, `Profile`, `Login`,
`MyProducts`, `About`, `BecomeSeller`, `SellerDashboard`, `SecureReader`, `DealsInbox`,
`ChatRoom`, `seller/UploadProduct`, `admin/AdminLayout` (light scoping only).

Deleted (dead code): the eight legacy landing components listed above.

---

## 5. Open items

* Real-account visual check of the gated screens listed in §3.
* `--nav-h` is a fixed 76 px to match the 60 px pill + 12 px padding + border; if the pill
  height changes, update it in `src/index.css`.
* The admin panel is still its own light-only design by design; it is scoped to
  `data-theme="light"` rather than converted to tokens.
