# Shega Gebeya — UI redesign notes

Last updated: 2026-12-02 (image reliability, hero v2, presence, upload, keyboard)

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

---

## 6. Second pass — the brand came back, the order was fixed

This pass is a correction of the first redesign: the home page had lost Gebeya's
identity and put content in the wrong order. Everything below is built on the same
token layer, so it works in light and dark without a second colour system.

### Home, top to bottom (new order)

1. Compact header: logo tile + "Gebeya", wallet chip, bell, avatar.
2. Greeting.
3. Search (in normal flow, not sticky).
4. Category chips — green "All" chip, every other chip carries its own tinted icon.
5. **Hero banner carousel** (new `src/components/home/HeroBanner.tsx`): the original
   `hero-1-shop.webp` / `hero-2-etb.webp` / `hero-3-track.webp` artwork, 2:1, radius
   28 px, soft shadow, no container block behind it, native swipe + autoplay, pagination
   as small white pills. The orange "Shop Now" inside the artwork is the banner CTA.
6. "Browse categories" icon row (`CategoryStrip.tsx` rewritten): 64 px pastel circles,
   one distinct Lucide glyph per category, "See all" link.
7. New arrivals rail, then the category product carousels — products start at ~590 px
   on a 360×860 phone, inside the first screen and a half.
8. Trust strip (`HomeHighlights.tsx` rewritten): one slim row of four compact
   icon + label pills that scrolls sideways, never a 2×2 grid. Moved below the rail.
9. "Deal of the day" compact card (kept from the previous home), then the seller
   marketplace block and "Have something to sell?".

The old featured-deal banner was replaced by "Deal of the day"; the discount badge and
the deal card use the new orange `--deal` token, which is the only other accent.

### Brand

* Gebeya green now drives the primary CTAs, the active chip, prices (`Price` renders
  in `text-accent`), the active nav item (`bg-accent/12`), section accents, the sign-in
  button, and a `page-glow` radial wash at the top of Home / Browse / Library / Profile.
* Active chips are green, never black.
* Orange is only for discount badges and the banner CTA.

### Categories

Every category gets a soft pastel circle from a fixed 8-colour palette
(`--tint-green|amber|blue|rose|violet|teal|orange|indigo`, themed per light/dark) plus a
unique icon from the single Lucide set. `categoryTint(key, index)` in
`src/lib/categoryIcons.ts` assigns them; no grey placeholder grid icons remain.

### Product cards

Discount badge is a small orange pill (`bg-deal`), the heart is a frosted glass circle
with a hairline ring, the image keeps the soft accent backdrop (no dark gradient), and
the price is larger with small cents.

### Product detail

* Hero capped at 42 vh, radius 28 px, `object-contain` on a soft tinted backdrop with
  the vertical thumbnail rail (and `+N` tile) on the left when there is more than one image.
* Price, discount, title, rating and the CTA all fit the first screen: the trust tiles
  and the delivery row moved below the price card.
* Tint: the dominant colour is extracted, rejected if it is too dark or too grey
  (falls back to brand green), then mixed toward white and used at 34% → 12% → page
  background, so it can never turn muddy.
* Floating CTA: outlined "Save" pill + solid green "Buy now · price" over a gradient
  fade and blur. The bottom nav and the chat FAB are hidden on this route.
* Price block: big price + small cents, stock line, quantity stepper pill, total.

### Profile

* Wallet card restored to a rich Gebeya-green gradient (brand → brand-2) with light
  type, a large faint wallet illustration, a white "Top up" pill and a translucent
  "History" pill.
* Menu (Orders, My products, Favourites, Become a seller) sits directly after the stats;
  account details follow; Settings with Appearance is at the bottom.
* Stats are Orders / Saved / Reviews — the duplicate wallet tile is gone. Wallet now
  only appears as the header chip and this card.
* Avatar fallback: initials on a green tint, with a small green camera badge instead of
  the old dark overlay that covered the photo.

### Global

* Header wallet chip shows the real balance and a tap hides/shows it (shared
  `shega_balance_hidden` key with the profile card).
* Bottom nav keeps real backdrop blur + semi-opaque token background; every page is
  covered by `nav-space` padding.
* One green chat FAB per screen (the Deals shortcut beside the nav pill), hidden on
  checkout, chat and product detail.

### Decisions and deviations

* **"Add to cart" was not added.** This app has no cart, cart context or cart page, and
  checkout only accepts a single product — inventing both would be a new feature and an
  architecture change. The outlined pill is the working **Save** (favourites) action
  instead. Say the word and we can build a real cart properly.
* The home search is no longer sticky. It sits in the required order under the greeting,
  which also removes the sticky-over-content class of bug entirely.
* `--brand-2`, `--brand-ink`, `--deal`, `--on-deal` and the eight `--tint-*` triplets were
  added to `src/index.css`; `brand2`, `deal`, `ondeal` added to `tailwind.config.js`.

### Verification

* `tsc --noEmit` exit 0, `vite build` exit 0 (index ~1,380 kB, 390 kB gzip; the >500 kB
  warning is pre-existing).
* Browser QA at 360×860 and 430×900 in both themes for Home, product detail and Profile:
  no horizontal overflow (`scrollWidth − clientWidth = 0`), banner at y≈253, browse row
  at y≈430, products at y≈594, PDP CTA at 762–860 with no nav underneath, profile
  wallet/settings correct.
* To render data-backed screens without credentials, Home/ProductDetail/Profile were
  temporarily fed sample data (a `?qa=1` branch and a temporary route) purely for
  screenshots; **all of it was removed before the build above**. Screenshots:
  `artifacts/qa2-home-360-light.png`, `qa2-home-360-dark.png`, `qa2-home-430-light.png`,
  `qa2-home-430-dark.png`, `qa2-home-360-light-scroll.png`, `qa2-pdp-360-light.png`,
  `qa2-pdp-360-dark.png`, `qa2-pdp-430-light.png`, `qa2-profile-360-light.png`,
  `qa2-profile-360-dark.png`, `qa2-profile-360-light-b.png`, `qa2-profile-430-light.png`.
* Not verified: real-account Browse/Library/Deals rows against live categories and
  products, and device-only behaviour (status bar, keyboard insets, haptics).

### Files touched in this pass

`src/index.css`, `tailwind.config.js`, `src/lib/categoryIcons.ts`, `src/App.tsx`,
`src/components/Header.tsx`, `BottomNav.tsx`, `CategoryStrip.tsx`, `ProductCard.tsx`,
`ui/Price.tsx`, `home/HomeHighlights.tsx`, **new** `home/HeroBanner.tsx`,
`src/pages/Home.tsx`, `ProductDetails.tsx`, `Profile.tsx`, `Categories.tsx`,
`MyProducts.tsx`, `DealsInbox.tsx` (title weight only).

---

## 7. Third pass — dark mode made the equal of the approved light theme

### 7.1 What was actually wrong in dark

Light mode was fine because every component used one set of tokens; dark mode broke
because a handful of classes were doing double duty as *both* a colour and a role:

* **Solid fills used the text accent.** `bg-accent` was the green accent, which in dark
  is `#2FBF71` (correct for text/icons, too pale for a white label to sit on). Same for
  `bg-ok`, `bg-warn`, `bg-danger`, `bg-info`: their dark values are *light tints* meant
  for text, so white-on-tint blocks turned into pastel slabs.
* **The ink token was used as a surface.** `bg-fg text-canvas` (toasts, primary buttons,
  the "Total paid" card) is a black card in light; in dark `--fg` is white, so those
  blocks became white cards.
* **The ink token was also used as a modal scrim.** `bg-fg/45…55` dimmed the page in
  light; in dark the same class paints a white veil over the app.
* **Hardcoded light-only colours** in a few spots: `bg-white` (Profile "Top up" pill,
  banner dots), the image beds, and the chrome/meta colour (`#0b0b0c`, a neutral black
  instead of the green-tinted `#0B0F0D`).

So the fix is token surgery, not per-page patches: split each *role* into its own token,
then sweep the classes once.

### 7.2 New tokens (all in `src/index.css`, mirrored in `tailwind.config.js`)

| Token | Light | Dark | Role |
|---|---|---|---|
| `--brand` | `20 122 68` | `47 191 113` | text, icons, accents, active nav |
| `--brand-solid` | `20 122 68` | `31 157 87` | button/badge **fills** |
| `--on-brand` | white | white | label on `--brand-solid` |
| `--ok/warn/danger/info-solid` | = `--success/warning/danger/info` | deeper fills | white-label status blocks |
| `--ink-card` | `17 17 19` | `27 34 30` | deliberately dark card / tooltip |
| `--scrim` | `0 0 0` | `0 0 0` | modal veil (never follows `--fg`) |
| `--raised` | white | `37 46 41` | control lifted off a track (segmented) |
| `--glow` | `31 180 98` | `47 191 113` | page-top wash |
| `--cat-tint-alpha` | `0.16` | `0.20` | category chip fills |
| `--status-tint` / `--status-ring` | `0.12` / `0.25` | `0.14` / `0.24` | semantic status cards |

Because the light values are *identical* to the old ones (`--brand-solid` = old `--brand`,
`--ink-card` = old `--fg`, `--ok-solid` = old `--success`, both status alphas kept at their
old light numbers), the class swaps below change nothing in the approved light theme.

Dark palette: page `#0B0F0D` (`11 15 13`), cards `#141A17`, elevated `#1B221E`, borders
`rgba(255,255,255,0.07)`, text white / 65% / ~47%, brand `#2FBF71`, fills `#1F9D57`.

### 7.3 The sweep (customer app only: `src/pages`, `src/components`, `src/context`, `src/lib`)

* `bg-accent` → `bg-solid` (70 places), `bg-ok/warn/danger/info` → `bg-*-solid` (14),
  `bg-fg` → `bg-inkcard` (5), `text-canvas` → `text-onink` (14).
* `bg-fg/40|45|50|55` → `bg-scrim/55` (16 sheets/modals) — one deliberate exception:
  the PDP gallery dot `bg-fg/20` is a hairline indicator, not a scrim.
* Status cards: every `bg-*/12` → `bg-*/[var(--status-tint)]` and `ring-*/25` →
  `ring-*/[var(--status-ring)]`, so light keeps 12 %/25 % and dark gets the requested
  14 %/24 %.
* Header logo tile and Profile "Top up" pill → `bg-onink` (the logo art is on white in
  both themes); banner dots → `bg-onink`.
* Active segment in `Segmented` (and the desktop nav pill) → `bg-raised`, so the active
  control is *lighter* than its track in dark instead of darker.
* Legitimately light-only hexes reduced to one: the four Google logo `fill`s in
  `Login.tsx` (brand asset, must not be re-tinted).

Repo-wide search at the end (excluding `src/src/` and `src/pages/admin/`):

```
hex:            only Login.tsx Google logo fills (#EA4335 #4285F4 #34A853 #FBBC05)
fixed palette:  no matches for bg-white / text-black / *-slate-* / *-gray-* / *-green-50 …
rgb()/hsl():    only token reads (theme.ts, categoryIcons.ts)
```

### 7.4 Section B fixes

* **B10 — bottom nav.** `.nav-glass` is now `surface / 0.85` with `blur(24px) saturate(1.8)`
  and `.nav-space` pads by `calc(76px + 32px + env(safe-area-inset-bottom))`. Applied to
  every nav-visible scroll page (Home, Browse, Search, Library, Deals, Profile, Wallet,
  Orders, Favorites, Notifications, Seller dashboard, Become seller, Upload product, the
  two policy pages) — the Library warning card can no longer sit under the nav.
* **B11 — Library thumbnails.** A missing thumbnail, a 404 or a deleted object now renders
  a category-tinted tile with the category icon (`categoryTint` + `categoryIcon`), and
  real thumbnails render `object-fit: cover` on a neutral backdrop. `ProductCard` got the
  same treatment (`img-bed` + icon fallback). While testing this I found a second bug:
  the loading `Skeleton` covered the placeholder forever when there was no image at all —
  it now only renders while an actual image is loading.
* **B12 — header tint.** `.page-glow` is a brighter, more saturated green
  (`--glow`, `#1FBA62` light / `#2FBF71` dark) as a linear + radial pair fading to
  transparent at 62 %, instead of the old low-alpha desaturated green over warm grey that
  read as grey-green.

### 7.5 Contrast in dark (measured, `#0B0F0D` canvas / `#141A17` card)

| Pair | Ratio |
|---|---|
| white on card | 17.7:1 |
| muted (65 %) on card | 7.8:1 |
| faint (~47 %) on card | 4.7:1 |
| brand `#2FBF71` on canvas | 8.1:1 |
| success / warning / danger / info text on card | 7.9 / 9.2 / 6.3 / 8.0:1 |
| **white on `#1F9D57` fill** | **3.5:1** |

The last row is the one pair that misses 4.5:1, and it is a direct consequence of the
requested fill colour: `#1F9D57` cannot carry white text at AA. Every *text on
background* pair (body, secondary, tertiary, links, status text) passes. If AA on button
labels matters more than that exact fill, `--brand-solid` needs to go to ~`#17804A`
(4.7:1) — one line in `src/index.css`, no other change.

### 7.6 Admin screens (deliberately light, and now honestly so)

Admin is a desktop tool that was always pinned light. It now sits in a `.theme-light`
scope (`:root, .theme-light` re-declares the light tokens) and the legacy `brand-*` /
`ink-*` scales were **left as fixed light hexes** so `bg-white` + `text-ink-900` inside
admin keeps working. Admin was not converted and was not visually QA'd.

### 7.7 Theme plumbing

* `index.html` declares `--canvas` inline for both themes and derives `theme-color` from
  it, so the native status bar can never drift from the page background; the pre-paint
  script still sets `data-theme` before the first frame.
* `src/lib/theme.ts` exposes `canvasChromeColor()` (reads `--canvas`) and uses it for the
  meta tag; `main.tsx` still maps dark → `StatusBar.Style.Light` (white icons).

### 7.8 Verification

* `./node_modules/.bin/tsc --noEmit` → exit 0.
* `./node_modules/.bin/vite build` → exit 0 (index 1,382 kB / 391 kB gzip; the >500 kB
  warning is pre-existing). Built twice: once before the last two edits, once after.
* Browser QA (cloud Chromium, real dev server) at 360×800 and 430×800, dark **and**
  light, for Home, Browse, Search, product detail, Library, Deals, Profile, Wallet,
  Orders. `document.documentElement.dataset.theme` was `dark` on every route and the
  page background computed to `rgb(11, 15, 13)`; no horizontal overflow.
  Screenshots: `artifacts/qa-dark360-*.png`, `qa-dark430-*.png`, `qa-light360-*.png`,
  `qa-light430-*.png`, `qa-dark-cards.png`, `qa-light-cards.png`.
* Product-card image bed, missing-thumbnail icon and PDP wash were checked on a
  temporary `/qa-visual` route (real `ProductCard`, three products: image / no image /
  404). That file and its route were deleted before the final build.
* Not verified, and this is the honest limit: **no Supabase project is configured in this
  environment** (`https://demo.supabase.co`), so catalogue, Library rows, Deals threads
  and Checkout pay no data — those routes render their loading/empty/error states only.
  Library's status cards and Checkout's pay bar were therefore checked by code and
  tokens, not by pixels. There is also no Cart page in this app (there never was — the
  buy flow goes product → Checkout → Pay), and no device to check Capacitor status-bar
  insets or haptics.

### 7.9 Files touched in this pass

`src/index.css`, `tailwind.config.js`, `index.html`, `src/lib/theme.ts`,
`src/lib/categoryIcons.ts`, `src/pages/admin/AdminLayout.tsx`, and the customer
screens/components: `Header`, `BottomNav`, `ProductCard`, `DealPanel`, `VersionGate`,
`PopupNotification`, `chat/NewChatSheet`, `home/HeroBanner`, `ui/Button`, `ui/Segmented`,
`ui/Sheet`, `context/ToastContext`, `Home`, `Categories`, `Search`, `ProductDetails`,
`MyProducts`, `DealsInbox`, `Profile`, `Wallet`, `Orders`, `OrderDetails`, `Checkout`,
`PayOrder`, `Favorites`, `Notifications`, `ChatRoom`, `SellerDashboard`,
`seller/UploadProduct`, `BecomeSeller`, `About`, `Login`, `PrivacyPolicy`,
`TermsOfService`.

### 7.10 Two intentional, sub-perceptual light-mode deltas

* `text-canvas` → `text-onink`: labels on dark fills go from the warm off-white
  (`246 245 242`) to pure white (`255`). 9/255, invisible, and it is what keeps them
  readable in dark.
* Modal scrims are now `rgb(0 0 0 / 0.55)` instead of `rgb(17 17 19 / 0.55)` — a hair
  darker in light, because a scrim must not follow the ink token into dark mode.

---

## 8. Product card pass (square artwork, price block, sold-out, heart, header offset)

Scope: every product tile — Home carousels and grids, Search (grid **and** list rows),
Browse/Search category results, Favorites, Library rows, plus the small product thumbs in
Checkout, Orders and SellerDashboard. Light visuals stay as approved; only the items below
changed.

### 8.1 Card silhouette + artwork

The card now uses the **old card's silhouette** (mobile card from
`backup/src-pre-redesign-…tar.gz`, geometry only — none of its copy, colours or logic):

* Square image **flush to the card's own corners**: full width, `aspect-square`, no inset
  bed, no margin, no inner radius — the card's `rounded-3xl` + `overflow-hidden` clips it.
* Card radius 24px, `bg-surface`, `shadow-soft`, no ring/border.
* Content padding `p-3.5`; badges sit 12px in from the image corners, full-width pill
  Buy button (`h-9`, `rounded-full`).
* Because the image is flush, the card image fills the tile (`object-fit: cover`) exactly as
  the old card did. This is a deliberate reversal of the earlier "never crop" rule **for
  this tile only**: with a flush square, `contain` letterboxed non-square photos on a
  tinted band, which is what looked broken. Small thumbnails (Search list rows, Library,
  Checkout, Orders, SellerDashboard) keep their padded `contain` treatment.
* Missing/broken thumbnails keep the tinted bed + category icon instead of a grey box.

### 8.2 Price block (`ui/Price.tsx`)

* Current price: brand green (`text-accent`), 700 weight, 20px, cents as a small
  superscript; `ETB` stays small and muted.
* Old price: 13px, weight 400, muted grey, line-through.
* The row is `flex-wrap`, so on a 360px two-column grid the struck price drops to its own
  line instead of being clipped by the card edge (it did clip before this pass).
* Discount badge is unchanged: orange `bg-deal` pill.

### 8.3 Sold out

* The image keeps full colour with a 12% dim (`opacity: .88`).
* A small "Sold out" pill sits top-left of the image (it replaces the discount badge in
  that corner); nothing is drawn over the artwork itself.
* The Buy button becomes the disabled, muted "Sold out" button (`bg-surface2`,
  `text-muted`).

### 8.4 Heart button

* Glass circle: `bg-white/80` + `backdrop-blur-md` + `shadow-soft` in both themes — never
  a grey circle in dark.
* Outline heart in ink (`text-inkcard`, dark in both themes, so it reads on white); filled
  red (`fill-danger`) when saved, with the existing pop animation.

### 8.5 Titles

* 15px, weight 500, two-line clamp with ellipsis, `break-words` so an emoji or a long word
  in a seller title cannot push the layout around.

### 8.6 Sticky header offset on Home

* New token `--header-h: 56px` and a `.anchor-header` utility
  (`scroll-margin-top: header + safe-area + 12px`), applied to every Home section.
  `scrollIntoView()` on such a section now lands it 68px from the top, clear of the 56px
  sticky header (measured in the browser).
* The greeting block got `pt-2` so the first line never sits flush against the header.
  (`html` `scroll-padding-top` was deliberately **not** kept: it stacked with the
  per-section scroll margin and produced a 136px offset.)

### 8.7 Where the same card is used

Home (`New arrivals` rail, category carousels/grids), Search results (grid + list rows),
Browse → category results (Search with `?cat=`), Favorites, Library rows. Library keeps its
own purchase row (Download / Rate / Support must stay), but uses the same square
contained artwork and tinted bed.

### 8.8 Verification

* `./node_modules/.bin/tsc --noEmit` → exit 0; `./node_modules/.bin/vite build` → exit 0
  (index 1,383 kB / 391 kB gzip; >500 kB warning pre-existing).
* Browser QA at **360** and **430** px, light **and** dark: card radius 24px, bed 1:1,
  bed radius 20px, `object-fit: contain`, price 20px/700, no horizontal overflow and no
  clipped price on any card. Screenshots: `artifacts/card-{light,dark}-{360,430}.png`,
  `artifacts/card-v3-{light,dark}-{360,430}.png` (final silhouette), plus
  `artifacts/home-*`, `artifacts/search-*`, `artifacts/favorites-*`.
* The card was exercised on a temporary `/qa-visual` route (real `ProductCard`: image /
  no image / sold out / long emoji title); that file and its route were removed before the
  final build.
* Not verified: real catalogue data (no Supabase project here — `https://demo.supabase.co`),
  so Search/Favorites/Library show empty states, and the Library row and Checkout/Orders
  thumbs were verified by class + token, not by pixels.

---

## 9. Calm-product pass — fewer icons, one colour per role, text first

Goal: the app should read like a product team made it, not a generator. Green is the only
action colour, orange is only a discount badge, everything else is ink / two greys / surface.
The logo, the brand green, the orange accent and the home banner artwork were not touched.

### 9.1 Global rules

* **Icons.** Decorative icons removed from info tiles (`ui/InfoTile` now renders label + value
  only, the `icon` prop is accepted and ignored), filter chips on Home, status pills, category
  chips, the trust strip, Profile stat tiles, Profile menu rows (rows now use one monochrome
  ink icon instead of a tinted circle), and the Deals list (no three-dot button). Icons remain
  on navigation, actions (heart, share, search, camera, mic, back, send, plus), category
  circles and menu rows art. One set only: Lucide, stroke 1.8–2.2.
* **Colour.** `categoryTint()` now returns a single neutral treatment (green at 10% + green
  glyph) instead of eight rotating pastels, so every category circle looks the same. The
  Wallet chip in the header is `bg-accent/10` + green icon + ink text; the bell lost its grey
  circle. No block uses blue / cream / purple / pink / tan any more in the screens touched.
* **Eyebrows.** `PageTitle` no longer renders an eyebrow and `SectionHead` no longer renders a
  caption, so "ACCOUNT", "BROWSE", "LIBRARY", "FRESH IN THE SHOP", "8 ITEMS",
  "ALL CONVERSATIONS" and every `uppercase tracking-*` label are gone. Callers may still pass
  `eyebrow`/`caption`; they are ignored rather than breaking. Titles are now single-colour
  30px / 600, left aligned. The only two-tone title left is the Home greeting.
* **Header wash.** `.page-glow` is a 120px gradient that ends in pure transparency (7% green,
  5% in dark) with no rectangular edge; the fake radial "wallpaper" behind the Deals inbox and
  the chat thread was deleted.
* **Radius + shadow.** `.card` is a 20px panel with a 1px hairline (6% light / 8% dark) and no
  shadow. `rounded-bento` (28px) is gone from the app (admin untouched), `rounded-tile` stays
  at 20px, inputs use 14px, buttons and chips stay pills. `shadow-soft` was dropped from all
  cards; `shadow-float` remains only on the floating nav / CTA surfaces.
* **Spacing.** One 20px screen gutter (`px-5`) across Home, Browse, Search, Library, Profile,
  Deals, Checkout, Orders, Product detail. Carousels express that gutter as *padding* with
  `scroll-padding-left: 20px` and `snap-proximity`, so the first card lines up with the section
  title and the last card keeps 20px of air.
* **Nav.** `.nav-glass` is 92% opaque + `blur(24px)` (solid fallback), so nothing reads through
  it. `.nav-space` still reserves nav height + safe area on every scroll page. Product detail
  and the chat thread hide the nav (already in `HIDE_NAV_ON`).

### 9.2 Avatar

* `components/ui/Avatar.tsx` paints initials immediately on `bg-accent/10` (ink-green letters)
  and fades the photo in over 300ms only after it decodes. A missing or broken URL simply never
  reveals the image — no broken-image glyph, no layout shift.
* The resolved URL now lives in **one** place: `AuthContext` resolves `profile.avatar_url`
  once (http URLs pass through, R2 keys are signed once), caches the result in
  `localStorage["shega_avatar_cache"]` keyed by the object key, and exposes `avatarUrl`. Header
  and Profile read it from the context; the avatar no longer needs a page-specific fetch.
* Upload now resizes to a 256×256 square WebP in the browser, names the object
  `avatar-<contenthash>.webp` and uploads with the matching content type. A versioned filename
  means the URL can be cached forever and never has to change between logins.
* **Still server-side (not changeable from the app repo):** the R2 bucket needs a public
  custom-domain origin (or public bucket URL) instead of presigned GETs, plus
  `Cache-Control: public, max-age=31536000, immutable` and a CORS policy that allows `GET`
  from the app origin. The `r2-download` / `r2-upload` edge functions own that; the client
  already does the right thing once the object URL is stable. A separate 128px thumbnail in a
  new `avatar_thumb_url` column would be the next step for list rows — there is no such column
  today, so lists use the single 256px object.

### 9.3 Product cards (`components/ProductCard.tsx`)

* The **Buy now button is gone from every card**; the whole tile is a link to the product page
  (the heart stops propagation). The card shows image, title, seller line, price — nothing else.
* Square artwork back on `object-contain` over the neutral `.img-bed` (`surface-2` in both
  themes), so nothing is cropped and there is no letterbox band in a tinted colour.
* Title 14px/500 two-line clamp, seller line 11px grey, price row pushed to the bottom with
  `mt-auto` so every price in a row aligns. Current price 19px/700 green with small `ETB` and
  cents; the old price sits on the same baseline, 11.5px, grey, line-through, wrapping only if
  it must.
* Discount stays an orange pill top-left, "Sold out" a neutral pill top-left, the heart a white
  glass circle top-right (red when saved), the card a 20px hairline panel with the image
  flush to the top (no card-in-card).
* Rail cards are 130px on phones (~2.3 visible with the next one peeking), 150px on `sm`,
  196px on desktop. `SkeletonCard` matches the new silhouette.

### 9.4 Home

* Greeting gets `pt-6` (clear of the header) and stays the one allowed two-tone light title —
  except the weight is now 600 for legibility; the phrase is unchanged.
* Search row is a 44px hairline field (kept camera + mic, both actions), category shortcuts are
  text chips with no icons, banner is 160px tall so the first rail is reachable without
  scrolling, category circles are neutral, the trust strip is four plain text chips.
* "Deal of the day" is one 20px hairline row with the orange percentage badge; the
  "Independent seller marketplace" and "Have something to sell?" eyebrows are gone.

### 9.5 Browse + the icon bug

* Root cause of the wrong icons was `assignCategoryIcons`: it matched keywords and then handed
  any leftover category a **random glyph from a rotating pool**, so Education could get
  cutlery and Productivity a music note. `lib/categoryIcons.ts` was rewritten: an exact
  name/slug table first (Design → pen tool, Design & Video → video, Education → graduation cap,
  Courses → play circle, Data → bar chart, Software → code, AI → sparkle, Books → book,
  Social Media Boosting/Marketing → trending-up/megaphone, VPN → shield, Productivity → check
  square, Tools → wrench, Research → magnifier, Documents → file text, Services → handshake,
  Memberships → crown, Business → briefcase, Finance → wallet, Entertainment → film,
  Lifestyle → heart, Health & Fitness → activity, Media → image, Art → palette), then ordered
  keyword rules, then a neutral **tag** icon for anything unknown. Nothing is index-based, so
  the same category has the same glyph on Browse and on Home.
* All circles use the same treatment (green 10% fill, green icon, no border) at 64px; the
  screen title is simply "Browse".
* **Duplicate categories to review in the database (not deleted):** `Design`,
  `Design & Video`, `Education` and `Productivity & Education` overlap, as do
  `Services` / `Business` and `Social Media Boosting` / `Marketing`. They should be merged in
  `categories` when the content team is ready.

### 9.6 Product detail

* Hero is capped at `min(34vh, 300px)`, centred, `object-contain`, radius 24px, and the image
  is `h-full w-full` inside an overflow-hidden box — the right-edge clipping is gone.
* The tint behind the hero is now 10% of the extracted colour (4% mid, fading to canvas). The
  extractor already rejects dark/dull photos, and when it returns nothing the `.pdp-wash`
  class is not applied at all, so those products sit on the plain page background.
* Seller line above the title, title 22px/600 clamped to two lines, category + type below in
  small grey. Info tiles are text-only bordered tiles. Bottom bar: 52px heart button (outline,
  red fill only when saved) + solid green "Buy now · price" pill, both inside the 20px gutter,
  with a gradient + blur behind and safe-area + 12px offset. Description still renders
  `whitespace-pre-wrap` so emoji are plain text with no layout shift.

### 9.7 Library

* Every purchase is one hairline card: 56px radius-14 thumbnail (`object-cover`, neutral bed,
  category-icon placeholder when the file is missing/broken), one-line ellipsised title, then
  date and "Paid: ETB …" in grey.
* Status is a single small text pill — Processing (grey + spinner), Ready (green), Seller
  removed file (amber) with its deadline as grey text underneath, Refunded (grey). The blue,
  cream, tan and green status boxes are gone.
* Actions: at most one solid green pill ("Get file" / "See details") plus plain green text
  links Order · Rate · Support on one row. No coloured action blocks.

### 9.8 Profile

* Title is "You"; the two-tone "@robel" line is now a small `@username` under the name in the
  card, with "Claim username" as a plain green link. Avatar uses the shared component with its
  camera badge; the default shopping-bag image is gone with it. Wallet card untouched.
* Stat tiles are text-only; menu rows are monochrome ink icons + label + chevron with hairline
  dividers; appearance sits in the Settings section at the bottom.

### 9.9 Deals + chat thread

* Inbox: "Deals" 30px/600 with a small grey line, a 36px search field (12px radius, grey fill,
  no border/shadow), an iOS segmented control (white thumb on a grey track) instead of a green
  block, and a compose icon beside the title (the old floating compose action is gone).
* Rows now sit directly on the page background — no card container, no shadow — with a 52px
  avatar (initials/green tint, people glyph for groups, megaphone for channels), 16px/600 name,
  two-line grey message, small grey time and a green unread count, and a hairline divider that
  starts 72px in (after the avatar). The three-dot menu was replaced with swipe actions
  (left → Mute / Delete, right → Pin / Read) plus long-press for the full menu.
* Thread: no coloured header and no wallpaper — the top bar is the page background with blur,
  back chevron left, 28px avatar + name centred, info icon right. Bubbles are 18px with a 5px
  tail corner on the last bubble of a run, green for sent / `surface-2` grey for received,
  max 75% wide, 8px between runs and 2px inside a run, with small centred day pills. The
  composer is a pill field with a `+` on the left and a round green send arrow that only
  appears when there is text. Escrow/offer card is a hairline 20px card above the composer.
* The escrow card is still rendered between the message list and the composer (it is pinned so
  it cannot scroll away or overlap), not duplicated per message. Making it a real inline
  message would need a `deal` message type in `messages`; noted as a follow-up.
* Keyboard: `@capacitor/keyboard` is **not** a dependency in this project, so no plugin was
  added. The thread uses `100dvh` + safe-area padding, which the Android webview resizes
  correctly; if the native plugin is added later, its `resize` mode should be set to `body`.

### 9.10 Dark mode

Everything above uses tokens only. A search for `#hex` outside the admin tool finds only
Google's brand colours inside the sign-in SVG (third-party mark, not theme). The two deliberate
whites are the glass heart on artwork and the banner pagination dots, which sit on images in
both themes. Page `#0B0F0D`, cards `#141A17`, hairline `rgba(255,255,255,.08)`, green `#2FBF71`
for text and `#1F9D57` for solid buttons all come from the existing tokens.

### 9.11 Verification

* `./node_modules/.bin/tsc --noEmit` → exit 0; `./node_modules/.bin/vite build` → exit 0
  (same pre-existing >500 kB chunk warning). Built after each group of changes; the project is
  never left broken.
* The temporary `/qa-visual` card harness was used and then deleted; `grep -rn "qa-visual"`
  over `src` is clean and `src/App.tsx` is back to its shipped routes.
* **Not verified visually in this run.** The dev server starts and serves, but this chat's
  cloud browser is gated ("Sign-in required / this page requires an authorized link") for both
  the `*.agent37.app` and `*.freebuff.site` preview origins, and the VM has no Chromium and no
  sudo to install its system libraries, so no 360/430 light/dark screenshots could be taken.
  The layout rules above were applied from the tokens and class-level review only. Screens that
  need real data (Home carousels, Search results, Favorites, Library rows, Product detail,
  Checkout, Deals rows, chat thread) still need a pass on a device or a signed-in preview.
  Older card screenshots (`artifacts/card-v3-*`) predate this pass and no longer represent the
  card.

---

## 10. Visual-bug pass and the A–H platform work (2 Dec 2026)

This pass fixed the reported layout bugs at their cause and added the missing
product-level features. Everything below is in the app; the database half is in
four new idempotent migrations.

### A. Home, rails and product cards

* **Carousel gutter — real cause.** `HScroll`, the category strip, the home
  highlight strip and the home category chips all used `-mx-5 … px-5`. The
  negative margin moved the scroll container 20px past the page edge, so its
  padding put the first card back at x=0. Those negative margins are gone: the
  scroll container now owns the gutter as `px-5` + `scroll-pl-5`, with no
  negative margin and no clipping parent. The last card gets its 20px from the
  container's inline padding.
* **Card peek.** Rail items use one shared `.rail-item` width:
  `clamp(128px, calc((100vw - 64px) / 2.3), 196px)` — about 2.3 cards at every
  phone width, so the next card peeks in.
* **20px page margin.** Page shells and every top-level content column use
  `px-5` (20px). The product page's loading state and Pay order were still on
  `px-4`; both fixed. Deals list was `px-4`; now `px-5`, so its rows line up
  with the title and the header logo.
* **One image box.** New `src/components/ui/ProductImage.tsx`: 1:1 square,
  `object-contain`, neutral `img-bed` token, shimmer while loading and a
  category-icon placeholder when there is no image (never "No image"). Used by
  `ProductCard` (rails, grids, favourites), the home deal-of-the-day row, the
  search list and the product page hero/thumbnails.
* **Equal heights.** Rail content is `items-stretch`, each `rail-item` is a flex
  child, and `ProductCard` is `h-full` with the price block `mt-auto`, so the
  price row sits on the same baseline in every card of a row.
* **Price rule.** One `Price` component (plus `formatEtb`/`priceParts` in
  `lib/utils`): always two decimals; ≥ 1 shows a bold green grouped number with
  superscript cents; < 1 renders plainly as `ETB 0.05`. The old "0 with tiny 05"
  case cannot occur.
* **Heart.** White glass circle (`bg-chip/80`, blur, hairline ring) with an ink
  outline heart, red filled when saved. The tokens `--chip` / `--on-chip` stay
  white in both themes, so the control reads on any artwork.
* **Bottom nav** stays `nav-glass`: surface at 92% + 24px blur, with a solid
  fallback where backdrop-filter is unsupported.

### B. Bottom-nav selection capsule

`BottomNav` renders one absolutely positioned 52px capsule behind the active
tab. Its position is measured from the active link (`offsetLeft`/`offsetWidth`),
and only `transform` and `width` animate (300ms,
`cubic-bezier(0.22, 1, 0.36, 1)`); reduced-motion removes the transition. Light
uses brand green at 12% (`--nav-pill`), dark uses white at 10%. Active icon and
label are `text-accent`; inactive stay muted. Tabs press to 0.96 and fire a
light haptic through `lib/haptics` (`@capacitor/haptics`, browser fallback).

### C. Image normalisation pipeline

* `lib/image.ts` — validation (image only, ≤ 10 MB), decoded preview, corner
  background sampling, uniform-border trim, and square rendering at any size.
* `components/ui/ImageCropper.tsx` — full-screen crop with an automatic first
  guess (trim → centre → pad with sampled background), drag, pinch/scroll zoom,
  Auto/Fit/Fill and Save. Avatars use the same screen with a round mask.
* Products emit `1024×1024` WebP (q85) plus a `512×512` thumbnail. Cards point at
  the 512, the product page at the 1024; the original product file is untouched.
* Seller upload (`UploadProduct`) and admin edit (`AdminProductEdit`) both go
  through the cropper. `r2-upload` now rejects non-images and images over 10 MB
  server-side (`kind: 'image'`, content type + size), so a client that skips the
  UI still cannot store a bad photo.
* `scripts/square-product-images.mjs` backfills existing pictures
  non-destructively (writes `-square.webp` and `-square-512.webp`, never touches
  the original). Commands are in §10.1 below.

### D. Profile, Shega ID, member ID

* The `@` is now a fixed prefix in a flex row, outside the input, which has its
  own padding — it can no longer overlap the first letter. `autocapitalize`,
  `autocorrect` and `spellcheck` are off.
* Validation: `^[a-z][a-z0-9_]{2,19}$`. Availability is debounced (420ms) against
  `check_username_available`, with checking/available/taken/invalid states, and
  Save stays disabled until the server says it is available.
* New full **Edit profile** screen at `/profile/edit`, opened from the profile
  card chevron and the avatar camera badge: photo sheet (Take photo / Choose
  from library / Remove) → circular crop → shared Avatar/cached URL; display
  name (2–40); Shega ID with the 30-day note and locked input; bio (160, live
  counter); read-only member ID; Save disabled until something changes with a
  loading state and toasts.
* **Member ID** (migration `20261202010000_profile_identity.sql`): `member_id
  text` defaulting to a random 100000–999999 value, unique and not null, with a
  collision-retry generator, a one-time backfill for existing rows, and a
  BEFORE UPDATE trigger that raises for *every* role if `member_id` changes. The
  profile card shows `ID 482 193` with a copy icon, a "Copied" toast and a
  light haptic.
* Public profiles come from `get_public_profile`, which returns only avatar,
  display name, username, member ID and bio. No email, wallet, role or
  timestamps leave the database.

### E. Deals and chat

* Swipe rows are gone. Swiping the Deals page moves All → Unread → Groups →
  Channels (and back), with the segmented capsule sliding; gestures that start
  in a horizontal scroller, are mostly vertical, or are shorter than 40px are
  ignored.
* Pin, Mute, Archive and Delete live in the long-press action sheet, with a
  confirmation step for Delete/Leave. "Mark as unread" is removed everywhere.
* The green floating compose button is removed; only the top-right compose icon
  remains.
* No spinners in chat: the thread shows shimmer message bubbles of different
  widths, and the inbox shows shimmer rows. The send button no longer spins.
* Telegram-style header: back arrow, 40px avatar, 17px/600 name with a grey
  subline ("online", "N members", "N subscribers"), left-aligned, one tappable
  area that opens chat details, three-dot menu on the right, no lock badge.

### F. Details pages

`/chat/:id/details` handles all three kinds from one `get_chat_details` call:

* Direct: large avatar (tap for full size), name, @username, member ID (copy),
  bio, Message, Send offer, Mute, Block, Report.
* Group: photo, name, description, member count, roster (each opens `/u/:id`),
  Leave; owner/admins also get change photo, edit name/description, add and
  remove members.
* Channel: photo, name, @handle, description, subscriber count, Mute, Leave;
  owner/admins also get photo/name/description.

Room photos use the same circular crop → WebP → R2 path. Authorisation is in the
database: `update_chat_details`, `add_conversation_members` and
`remove_conversation_member` all call `can_manage_conversation` (owner, room
admin, or platform admin). Hiding the button is not the control.

### G. Two-sided custom offers

* `create_deal_offer` accepts offers from either participant (still private
  chats only), with title, description, price, delivery days and an optional
  linked product. Server validation: price 0–10,000,000, title 2–120, note ≤600,
  delivery 1–365, product must belong to that seller.
* Offers render as an inline card in the thread (title, price, delivery, status
  line, progress). The recipient gets Accept & pay, Decline and Counter; the
  creator gets Withdraw. Counter prefills the form and marks the previous offer
  `superseded`. You cannot accept an offer you created.
* The buyer always pays. `accept_deal` is unchanged: it locks the deal row,
  checks the buyer's wallet, and moves the amount into the existing escrow flow.
  A low balance returns a clear message with a Top up action and leaves the
  status alone. Expired offers can never be paid (trigger + sweep).
* Statuses: Offer sent, Funded in escrow, Delivered, Released, Declined,
  Expired, Superseded, Disputed/Refunded. Pending offers expire after 48 hours
  (`expire_deal_offers`). Sending, declining and accepting all write a
  notification for the other person.

### 10.1 Migrations and the one-time image backfill

Apply in order (any of: `supabase db push`, the dashboard SQL editor, or your
usual migration runner). They are additive and idempotent — no table or row is
dropped, and existing values are only filled when empty:

1. `supabase/migrations/20261202010000_profile_identity.sql` —
   member IDs, bio, username rules/30-day window, public profile RPC.
2. `supabase/migrations/20261202020000_user_safety.sql` — blocks and reports.
3. `supabase/migrations/20261202030000_two_sided_offers.sql` — offer fields,
   expiry, counter/supersede, decline notification, expired-accept guard.
4. `supabase/migrations/20261202040000_chat_details_management.sql` —
   descriptions, channel handles, details/management RPCs.

R2 function: redeploy `r2-upload` to pick up the image type/size checks.

Existing product pictures (optional, keeps originals):

```bash
npm i -D sharp
node scripts/square-product-images.mjs ./path/to/images --out ./images-square
# upload images-square/* to R2 or the product-images bucket, then point rows at
# the new files; the old objects are still there.
```

### 10.2 What was verified, and what was not

Verified:

* `npx tsc --noEmit` exits 0 and `npx vite build` succeeds after every section.
* The app was rendered in the cloud browser against the dev server at 360px and
  430px, light and dark: Home, You/Profile, Edit profile and the Deals inbox all
  paint with the correct tokens, no horizontal overflow (`scrollWidth ===
  clientWidth` at both widths), the logo/brand colours/home banner are intact,
  the `@` sits outside the username field, and the nav capsule is visible behind
  the active tab.

Not verified, and why:

* The project points at `https://demo.supabase.co`, so no products, conversations
  or profiles exist. Card rails, heart states, price rendering, chat bubbles,
  details pages, admin/seller upload and the offer/escrow flows could not be
  exercised end-to-end. Their logic was typechecked and built, not observed.
* The four migrations were not run against a live database from here (no
  project keys), so RLS/trigger behaviour needs a pass on staging.
* Presence is not implemented, so a private chat's subline reads "online" rather
  than a real "last seen …".
* The offer card sits at the end of the thread (it scrolls with the messages)
  rather than interleaved at the exact message that created it; a `deal` message
  type would be needed for true inline positioning.

## 11. Fourth pass — full-bleed artwork, the product hero, light-first theme

### A. Product card

* `ProductImage` no longer has a padded inner panel. The artwork is flush with
  the card's top, left and right edges (verified: image offset 1px from the card
  border, image width = card width − 2px borders), the card's own 24px radius
  clips it, and the 1:1 box never shows a second grey: there is no `img-bed`
  fill behind the picture any more.
* Square files (all new uploads) fill the box exactly through `object-contain`.
  Old non-square files stay whole and the empty space is filled by a blurred,
  scaled copy of the same file (`background-image` + `blur(24px)` +
  `scale(1.2)`, overscanned with `-inset-4` so the blur never fades to the page
  colour at the edges). No beige or grey bars anywhere.
* Sold out is the same full-bleed image with a 12% `--scrim` dim and the "Sold
  out" pill. The Gemini card no longer shrinks or shifts its picture.
* **Heart ring bug.** The ring was `ring-1 ring-onchip/10`, but `chip`/`onchip`
  were never declared in `tailwind.config.js`, so no ring colour was emitted and
  Tailwind's default blue ring showed on every heart. Both tokens are now real
  colours, the ring is gone, and the only outline is
  `focus-visible:ring-2 ring-brand/70`. The button is a 36px white glass circle
  (`bg-chip/85` + `blur(12px)` + soft shadow), ink outline heart, red
  `--danger-solid` fill when saved — it stays visible on the black Claude art.
* One component everywhere: Home grid, both carousel styles, Search (grid and
  list), Favourites, Browse and Deal of the Day all render `ProductCard` /
  `ProductImage`.

### B. Product detail hero

* The hero is full width at the very top of the page, edge to edge, drawn under
  the status bar and the controls, `height: min(36vh, 320px)`.
* Behind the artwork is the same image, blurred 24px and scaled 1.2, fading into
  the page through a bottom gradient. The old dominant-colour `pdp-wash` tint
  block and its canvas colour sampler are deleted.
* The artwork is a definite square of `min(36vh, 320px) − 24px` (264px at 360,
  296px at 430), centred, `object-contain`, 24px radius, soft scrim shadow. It
  never crops and never touches an edge unevenly — measured inside the hero and
  exactly centred at both widths.
* The discount badge is an orange `--deal` pill 20px from the hero's left and
  bottom edges.
* Back / heart / share are 40px white glass circles (`--chip` at 85%, 12px
  blur) with ink icons and a red filled heart when saved.
* Title, price card and Buy bar are untouched; at 360×800 the price card starts
  at 381px and the Buy bar ends at 788px, and at 430×900 at 888px — both on the
  first screen without scrolling.
* More than one photo adds a swipe gesture (40px threshold) and a dot indicator;
  the vertical thumbnail rail is gone.

### C. Light is the default

* New key `theme_pref_v2` in `src/lib/theme.ts` and the pre-paint script in
  `index.html`. With no stored value the app starts in **light**, whatever the
  phone's system theme is (checked with the browser emulating a dark phone while
  storage was empty: `data-theme="light"`, `theme-color: rgb(246, 245, 242)`,
  status-bar style `default`).
* One-time migration from the old `sg_theme` key: an explicit `light` or `dark`
  is kept (verified: legacy `dark` → dark), an old `system` or an empty value
  moves to light once (verified). The old build wrote `system` for everyone who
  never picked anything, so a deliberate "System" choice made before this update
  is indistinguishable from that default and also lands on Light; the user can
  pick System again and it is stored as a real choice from then on.
* `<html data-theme>`, `color-scheme`, the `theme-color` meta and the iOS
  status-bar style are all set before first paint, so there is no dark flash.
  The splash/window background is the light canvas.
* Settings → Appearance shows Light selected by default (verified in the
  browser); the caption now reads "Light by default. Pick dark or follow your
  phone."
* `chip` and `onchip` were added as real Tailwind tokens so every white-glass
  control resolves to a themed colour instead of an implicit default.

### D. QA performed

Rendered in the cloud browser against the dev server with a temporary local data
stub (flat-colour SVG product photos: square, 900×500 non-square, out-of-stock,
and a three-image product) so real cards and the hero could be measured; the stub
was removed before building and the real `src/lib/supabase.ts` is unchanged.

* Home 360 light and dark, Home 430 light; Search 360 dark; Favourites 430 dark;
  product detail 360 dark, 360 light, 430 light (non-square artwork) and 430
  dark (three images).
* No horizontal overflow on any screen (`scrollWidth === clientWidth`).
* Card artwork flush to the card edges; out-of-stock artwork the same size as
  every other card; no beige or grey bars on the 900×500 file in either theme.
* Hearts: 36×36, `rgba(255,255,255,0.85)`, no ring, no outline in the resting
  state, readable on the black artwork.
* Hero: artwork square, centred, inside the hero at both widths; badge 20px from
  the left and bottom; controls 40×40 white glass with 12px blur; Buy bar on the
  first screen.
* Fresh install (empty storage, dark phone) opens light; legacy `sg_theme=dark`
  is preserved; legacy `sg_theme=system` moves to light; Appearance shows Light.

Still not verified: the real database path (the project still points at
`https://demo.supabase.co`), so live product files, favourite writes and the
placeholder/no-image states were not exercised against real data, and the
migrations still need a staging run.

---

## 12. Image reliability, product hero v2, real presence, upload and keyboard pass (2026-12-02)

Every item below starts from the root cause, not the symptom. Nothing outside the
named areas was restyled, and every colour still comes from a token.

### A. Home product images failing to load

Three separate causes, all in the shared image path:

1. **R2 keys were used as `src`.** A stored reference is either an https URL or a
   bare key like `<uuid>/products/<hash>-512.webp`. Only `Home` resolved keys via
   `r2-download`; `ProductCard` (used by Search, Favourites, Deals), the Search
   list rows and the product hero passed the raw key. The browser then resolved it
   against the current page and 404'd, which is why the same product could look
   broken in a list and fine somewhere else. Resolution now lives in one place,
   `src/lib/media.ts` (`resolveMediaUrl`, memoised + de-duplicated per session), and
   `ProductImage` / the hero sign keys themselves.
2. **The image was hidden until `onLoad`, and `onLoad` never fires for an
   already-complete image.** A cached or previously-decoded file (opening a product
   and coming back) mounted with `img.complete === true`, so `opacity-0` was never
   lifted: a blank box. `ProductImage` now checks `img.complete && naturalWidth > 0`
   on mount, and it never hides the photo: a shimmer sits *behind* it and the photo
   paints over the shimmer when it decodes.
3. **Resolution was serial.** Home awaited one `r2-download` call per product in a
   `for` loop (up to 500 products) before painting. That loop is gone; images start
   immediately and resolve in parallel through the shared cache.

Also fixed while there:

* `onError` falls back to the original full-size file, then to the neutral
  placeholder with the category icon. Never a broken-image box.
* `loading="lazy"` is gone from carousels and the first eight cards (`eager` prop →
  `loading="eager"` + `fetchPriority="high"`), `decoding="async"` everywhere.
* Sold-out cards keep the identical full-bleed image plus the 12% dim.

### B. Card artwork fills its square

`ProductImage` is now `object-fit: cover; object-position: center` on an
`aspect-square` box that is flush to the card's top, left and right edges. The
blurred-copy backdrop, the `object-contain` fallback, the padding/inner-box and the
`img-bed` bed are gone, so a wide file (the Muse artwork) is cropped at the sides
and no band can appear under any image. One component drives Home grid, carousels,
Search, Favourites, Browse and Deal of the Day.

### C. Product detail hero (Airbnb style)

* Photo: full width, edge to edge, starts at y=0 under the status bar,
  `height: clamp(260px, 38vh, 340px)`, `cover`, no radius, no shadow, no frame, no
  blurred copy, no colour tint, no gradient scrim over it.
* Controls: 40×40 white-glass circles at `calc(env(safe-area-inset-top) + 12px)`,
  ink icons, red filled heart when saved.
* Sheet: the page background, `border-top-radius: 28px`, `margin-top: -24px`
  (measured overlap exactly 24px), 20px side padding, scrolls with the page.
* Multiple photos: a native horizontal scroller with `snap-x snap-mandatory` and
  `snap-center` slides (so the swipe is the browser's own gesture and cannot fight
  the vertical scroll), with a dot pill 34px from the hero bottom, i.e. above the
  24px sheet overlap.
* The discount pill moved out of the photo into the price card, next to the price.
* Title, seller row, price card, quantity, info tiles and the fixed Buy bar are
  unchanged.

### D. Profile picture upload — "failed to fetch"

**Root cause:** the browser PUT the file straight to R2 with a pre-signed URL.
Without a matching bucket CORS rule the browser blocks that request and `fetch`
throws a bare `TypeError: Failed to fetch`; no amount of error handling in the app
can fix that. Fixed at the source:

* `supabase/functions/r2-upload` now accepts the bytes (`fileBase64`) and writes the
  object to R2 server-side with the AWS signer, returning `fileKey` plus a 15-minute
  GET URL. Browser → R2 CORS is no longer in the path. The old pre-signed PUT is
  still returned for a client that sends no bytes, and the app falls back to it if
  it is talking to an older deployment.
* The photo is cropped to a square, then rendered to **512×512 WebP in the browser**
  (`resizeSquareBlob`) and a **128px thumbnail** is generated and uploaded next to it
  (best effort — a failed thumbnail never fails the photo).
* After the profile row is updated, `AuthContext.applyAvatar(key, url)` writes the
  new value into the global store, so header, chat lists, thread and profile show
  the new picture immediately, with no reload.
* Errors are human: no connection / file too large / unsupported file / try again.
  The real error is always logged to the console, and the inline error card has a
  **Retry** button that re-runs the same upload.
* `ChatDetails` group/channel photos use the same server-side path.

### E. Member ID

`formatMemberId` no longer inserts a space: the ID is one plain six-digit number
(`123462`). Every screen that shows it (Profile, Edit profile, user profile, chat
details) uses that one function, and copy writes the same raw value.

### F. Light mode still opening dark

**Root causes:** (1) the service worker served `/index.html` **cache-first**, so a
device kept the first shell it ever cached — the old pre-paint theme script and old
bundle — no matter what shipped afterwards; (2) the Android theme inherited
`Theme.AppCompat.DayNight`, which lets the OS force-dark a light app.

Fixes:

* `public/sw.js`: navigations and HTML are **network-first** (cache only as the
  offline fallback), hashed assets stay cache-first, cache bumped to `shega-v2`.
* `theme_pref_v3` is the new key. On the first run of this build everybody moves to
  **Light** once and both older keys (`theme_pref_v2`, `sg_theme`) are deleted.
  From then on the Settings picker is stored and respected.
* Dark tokens apply only under `[data-theme='dark']`; no `prefers-color-scheme:
  dark` block exists in CSS, so nothing can darken by itself. `color-scheme` is set
  on the root (`light`/`dark`) from the same state, and the only media query left is
  the pre-paint script resolving an explicit "System" choice.
* Android: `Theme.AppCompat.Light.NoActionBar` + `android:forceDarkAllowed=false`
  on every theme, `WebView.setForceDarkAllowed(false)` in `MainActivity`, window
  background set to the light canvas token, PWA `background_color` matched.
* `theme-color`, the iOS status-bar style and the native `StatusBar` style still
  follow the active theme, applied before first paint.

### G. Real online status

* New migration `supabase/migrations/20261203000000_presence.sql`:
  `profiles.show_online_status` (default true) and
  `user_presence(user_id, last_seen_at)` with RLS. The timestamp lives in its own
  table on purpose: `profiles` is readable by every signed-in user, so a column
  there could only be hidden in the UI. With RLS, a hidden user's row is unreadable
  through the API; `get_user_presence()` is the only reader and returns no timestamp
  when sharing is off. `touch_presence()` stamps the time server-side (a client
  cannot forge it) and `set_online_status()` is the Settings toggle. The
  self-update guard's allow-list now includes `show_online_status`.
* `src/lib/presence.ts`: Supabase Realtime Presence on one shared channel plus a
  30-second heartbeat that also writes `last_seen_at`; untrack + a `keepalive`
  write on `visibilitychange → hidden`, `pagehide` and sign-out. A user is online
  only if presence is active **or** `last_seen_at` is under 70 seconds old.
* Chat header subline: `online`, `last seen just now`, `last seen 5 minutes ago`,
  `last seen today at 3:42 PM`, `last seen yesterday at 3:42 PM`, `last seen Nov 29`,
  or `last seen a long time ago` when there is no timestamp. Groups still show
  "N members" and channels "N subscribers" — never "online".
* Settings → "Show my online status and last seen" (on by default). When it is off,
  others see "last seen recently" **and** the user cannot read anyone else's exact
  status either.

### H. Chat keyboard white screen / page drag

* The thread is a locked full-screen layout: `flex` column at
  `100dvh` → `var(--app-height)` (fallback), header fixed in the column, message list
  `flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain`, input bar
  a normal flex child (not `position: fixed` relative to the layout viewport).
* While the route is open, `html` and `body` get `app-locked` (overflow hidden,
  `position: fixed`, width/height 100%, `overscroll-behavior: none`) and are released
  on the way out.
* Viewport meta now includes `interactive-widget=resizes-content`;
  `src/lib/viewport.ts` tracks `visualViewport` resize/scroll into `--app-height` and
  forces the page back to 0,0 if a locked route is ever panned.
* Safe-area padding on the input bar applies only while the keyboard is closed, so
  the bar sits directly on the keyboard. Opening the keyboard scrolls the list to the
  newest message (the list scrolls, never the document).
* Capacitor Keyboard `resize: 'body'` configured; `Sheet` now sizes to
  `--app-height`, so sheets with text fields stay above the keyboard too.

### I. Keyboard closing after send

* The send button has `tabIndex={-1}` and cancels `pointerdown`/`mousedown`, so it can
  never take focus from the input; attach and emoji do the same, as do the "+" menu
  rows, so returning from the attachment menu keeps the keyboard up.
* After sending, the value is cleared and `input.focus()` is called again, both
  immediately and after the async send resolves.
* The composer is a memoised `Composer` component with stable handlers and the same
  input element (no key changes, no conditional swap), so adding a message does not
  re-render or re-focus it; the sent message is inserted optimistically.
* The keyboard closes only on a tap outside (the conversation), or by leaving the
  chat. No `blur()` is called anywhere in the send, offer or attachment path.

### J. QA performed

Rendered in the cloud browser at 360×800 and 430×932 against the dev server, with a
temporary local data stub (square, wide 1200×600, tall 600×1200, no-image and
sold-out products; one direct chat with three messages). The stub and the temporary
mock profile were removed before the final build; `src/lib/supabase.ts` is unchanged.

Measured results:

* Home, fresh install with empty storage: 14 images, every card photo `object-fit:
  cover`, `opacity: 1`, `complete: true`, `loading="eager"`, 1px card border inside
  the card (dx = dy = 1), no bars. Cold reload paints them all on the first frame.
* Fallback chain: a deliberately broken thumbnail swapped itself to the original
  file and showed fully; a product with no image showed the category icon and no
  `<img>`; opening a product and coming back (the cached-image case) left the card
  visible with no stuck shimmer.
* Product hero 360: from y=0, 304px (38vh), radius 0, no shadow, `cover`; sheet top
  280 = 24px overlap, 28px radius, canvas background, 20px padding; back button
  40×40 at top 12 with `rgba(255,255,255,0.85)`; discount pill inside the price card;
  price card bottom 636 < Buy bar top 704. At 430: hero 340px, radius 0, price card
  still fully above the Buy bar, desktop Buy button hidden.
* Theme: fresh install on an emulated dark phone → `data-theme="light"`,
  `theme_pref_v3="light"`, `theme-color: rgb(246, 245, 242)`, status bar `default`.
  Picking Dark stores `dark` and survives a reload; picking Light restores it.
* Profile: member ID renders `123462` (no space); online-status switch on by default.
* Chat: `html`/`body` locked (`position: fixed`, `overflow: hidden`), `--app-height:
  800px`, screen 0–800, list 62–739 (`overflow-y: auto`, `overscroll-behavior:
  contain`), composer 739–800 as a flex child, document not scrollable, `scrollY` 0.
  Subline renders the real label ("last seen 5 minutes ago").
* Keyboard/send: focus stays on the message input after each send, the field clears,
  three messages in a row all appear, the list ends pinned to the newest message
  (scroll delta 0) and the document never scrolls; tapping the conversation is what
  dismisses focus.

Deployment steps this code needs:

1. Run `supabase/migrations/20261203000000_presence.sql`.
2. Redeploy the `r2-upload` edge function (the server-side upload path and the
   human error messages live in it).
3. Optionally add the bucket CORS rule for the legacy pre-signed path: origins
   `https://shegagebeya.com`, `https://localhost`, `capacitor://localhost`,
   `http://localhost`, `http://localhost:5173`; methods GET/PUT/POST/HEAD; headers
   `Content-Type` and `x-amz-*`; expose `ETag`; max age 3600. Not required for the
   new path.
4. Rebuild the Android app for the theme forced-dark change.

Still not verified here: the project points at `https://demo.supabase.co`, so real
R2 uploads, two-account presence, favourite writes and the migrations themselves
could not be executed — they need a staging run with the steps above. The keyboard
was verified structurally (locked layout, measured `--app-height`, flex geometry,
focus retention) rather than with a real on-screen keyboard in this environment.

---

## Current pass (light-only theme, header brand, product gallery, payment UI, presence, avatar)

### What changed

* **Theme (A):** `theme_v4` now stores only `light` or `dark`; a missing value is set to
  `light` regardless of old `system`/`dark` storage. The root class is applied in
  `index.html` before first paint. `matchMedia('(prefers-color-scheme: dark)')` is gone
  from the app, `:root` is `color-scheme: light`, and Android `forceDarkAllowed` /
  algorithmic darkening are disabled. Settings → Appearance has exactly Light and Dark.
  `20261203010000_theme_light_default.sql` migrates server profile values to light,
  adds the `theme` column/check constraint, and the profile guard allow-list includes it.
* **Header (B):** the header is mounted once in `App.tsx` for the tab routes, reads
  “Shega Gebeya”, shows the whole-number wallet as `ETB 9999` (`ETB ••••` when hidden),
  truncates only after reducing mobile gaps and chip padding, and fits at 360px with no
  horizontal overflow. The loader also carries the brand name.
* **Product detail (C):** normal top bar on the page background (back, heart, share),
  square gallery card `min(100vw−40px, 360px)` with 24px radius and hairline border,
  cover for square assets and contain for old non-square assets, scroll-snap gallery,
  dot indicators, price card and Buy bar visible on first load at 360/430.
* **Payment (D):** “Pay order” title/back, clean amount card with green status dot,
  delivered-to card, two official-logo rows with a real selected state and check radio,
  clean numbered transfer card, tap-to-copy account/amount with toast, fixed blurred
  Continue pill above the safe area, and compact shield info line. Loading, error and
  pending states use the same tokens. Logic untouched.
* **Presence (E):** `touch_presence()` stamps `now()` for `auth.uid()`; the client sends
  an immediate heartbeat on start/login/foreground and every 30s while foregrounded.
  `get_user_presence()` is the only reader and obeys `show_online_status`; the chat
  header resolves RPC → table fallback → “last seen recently”, and only a real null
  renders “last seen a long time ago”.
* **Avatar (F):** signed avatar URLs are no longer stored in localStorage; the profile
  session resolves a 128px thumbnail before first render, a module-level loaded cache
  prevents initials/fade on remount, the header is persistent across routes, and
  uploads await the 128px thumbnail before updating the profile.

### Verification in this pass

* `./node_modules/.bin/tsc --noEmit` and `./node_modules/.bin/vite build`: passed.
* Fresh browser storage with an emulated dark phone: `data-theme=light`,
  `theme_v4=light`, `color-scheme: light`; Appearance shows Light/Dark with no System.
  Picking Dark stores `dark` and survives reload.
* Header at 360/430: `Shega Gebeya` fully visible (clientWidth 111 = scrollWidth 111),
  wallet `ETB 9999` → `ETB ••••` on tap, document horizontal overflow 0. The same
  `<header>` DOM node (marker `keep`) survived Home → Browse → Library → You repeatedly.
* Product detail stubs at 360/430: square 305/360 card with 24px radius and 1px border,
  price card and fixed Buy bar in the first 800/900px view, no horizontal overflow.
  Payment stubs: both `/payment/telebirr.png` (450×450) and `/payment/cbe.png` (735×720)
  loaded, Continue disabled until a method was chosen, then enabled; verify stayed
  disabled until a reference is entered.
* Local PGlite run of `20261203000000_presence.sql` and
  `20261203010000_theme_light_default.sql`: `touch_presence()` stamped user A’s row,
  `get_user_presence()` returned that timestamp, and a second user had no row; old
  `system` and `dark` profile values both migrated to `light`, and re-saving `system`
  was rejected by the check constraint.

### Limitations / deployment

* No live Supabase project or credentials are available in this checkout, so the
  migrations were verified locally in PGlite, not against the live database. Apply both
  migrations to staging/production.
* The avatar flow could not be exercised with a real uploaded photo or two signed-in
  accounts; it was verified structurally (preload, 128px thumbnail, module cache, no
  persisted signed URL) and with the mock profile. Repeat the two-account presence and
  real-photo checks after deploying.
* Official payment logos are committed at `public/payment/telebirr.png` and
  `public/payment/cbe.png` from the supplied attachments; no logo placeholders remain.

## Current pass — issues A–I (2026-12-04)

### What changed

* **A. Product images fill their card.** `src/components/ui/ProductImage.tsx` is the one
  shared component: `object-fit: cover`, `object-position: center`, no contain/backdrop/
  letterbox padding, and a failed load falls back to a neutral tile instead of a shrunken
  image. `ProductDetails` hero is square (`min(100vw−40px, 360px)`, 24px radius) with a
  scroll-snap gallery and dots; every gallery image is `object-cover object-center`.
  `Checkout`, `Orders` and `SellerDashboard` thumbnails moved from contain to cover.
* **B. Reviews hidden, still enforceable.** `src/lib/features.ts` exports
  `REVIEWS_ENABLED = false`. The product reviews section/tab/rating, the no-reviews state,
  the Profile review statistic, and the review actions in `MyProducts`, `Orders`,
  `DealsInbox` and `ChatRoom` are gated behind the flag. The migration adds a
  `reviews_enabled` feature flag plus a `BEFORE INSERT` trigger that raises when the flag is
  off, so the server rejects new review writes. Existing review tables and rows are
  untouched.
* **C. Product escrow removed.** The escrow card and escrow wording are gone from the
  product detail page; price, delivery and Buy are unchanged. Escrow wording that belongs
  to the wallet, deal panel, admin disputes and the home trust strip was left as is.
* **D. Avatar upload reliability.** Uploads now write a unique key
  (`avatar-<hash>-<timestamp>`), the R2 upload/download functions are used only for public
  URLs (`R2_PUBLIC_BASE_URL` / `R2_PUBLIC_URL`), the returned URL is preloaded with
  `Image()` (`verifyImageUrl()`) before the profile row is written, and the avatar is
  applied immediately after a successful check. `resolveAvatar()` and `resolveMediaUrl()`
  no longer cache null or failed resolutions, so a transient failure no longer sticks for
  the session.
* **E. Exact last-seen times.** `src/lib/presence.ts` formats exactly: “just now” under a
  minute, “today at 8:04 AM”, “yesterday at 8:04 AM”, “Nov 29 at 8:04 AM”, and adds the
  year for older dates. No “last seen recently”. Sign-out calls `leavePresence()`, and
  `get_user_presence()` treats a *missing* privacy row as visible (a null value no longer
  means hidden), while `show_online_status = false` still hides the timestamp.
* **F. Chat header never sticks.** Self-chat shows your own name with “Saved messages”;
  a missing profile shows “Deleted account” with a neutral `UserRound` avatar instead of a
  placeholder name; an RLS/network failure falls back to the denormalized
  `conversation.peer_name`/`peer_avatar` row with a skeleton and an explicit Retry; a 2s
  timeout guarantees the header resolves instead of spinning.
* **G. Atomic custom offers, payer/payee model.** The migration adds `payer_id`/`payee_id`
  (backfilled from `buyer_id`/`seller_id`), a single atomic `accept_deal()` that funds the
  escrow, writes the ledger row and flips the status in one transaction with an
  idempotency guard, and an 8-argument `create_deal_offer(..., p_i_am_selling)` that
  derives payer/payee on the server: “I’m selling” makes the other person the payer,
  “I’m buying” makes the creator the payer. `DealPanel` has the segmented control, shows
  only the role-appropriate buttons (creator: “Waiting for response”/Cancel; payee:
  Accept; payer: “Accept & pay” with a top-up path when the balance is short), never
  writes wallet balances from the client, debounces realtime refreshes to 250ms, and
  renders exactly one inline error per failure with plain wording. Offer statuses and the
  existing release/refund/dispute functions are unchanged.
* **H. Equal seen checkmarks.** One `MessageTicks` SVG component draws the same 16×11
  double check for sent/delivered/seen; only the colour changes, so the three states are
  geometrically identical.
* Removed the temporary Supabase URL/key debug logging from `src/lib/supabase.ts`.

### Verification in this pass

* `./node_modules/.bin/tsc --noEmit` and `./node_modules/.bin/vite build`: passed (only
  the existing chunk-size warning).
* Local PGlite run of `20261204000000_offers_payer_payee_reviews.sql` plus the earlier
  escrow migrations, with two funded users:
  * Seller-created offer accepted by the buyer: buyer 100 → 90, seller stayed 1000,
    one `escrow` row and one ledger row, one order.
  * Buyer-created offer accepted by the seller: creator (buyer) 90 → 70, seller
    unchanged, second escrow/ledger/order set.
  * Double tap on Accept: second call returned `already_paid` with every balance
    unchanged (no double debit).
  * Payer with 5 ETB against a 100 ETB offer: offer stayed `pending`, balances unchanged.
  * Expired offer: became `expired`, balances unchanged.
  * Review insert with the flag off: rejected by the trigger; the pre-existing review row
    survived.
  * Presence: a user with a null privacy value was visible with its exact timestamp; a
    user with `show_online_status = false` was hidden.
* Browser QA with the demo account: the product hero measured 303×303 at 360px and
  358×358 at 430px with `object-fit: cover` / `object-position: center` from a 1600×600
  source, and Home cards were square and covered; no “Reviews” or escrow text on the
  product detail page; the self-chat header showed the own name plus “Saved messages”; a
  missing profile showed “Deleted account”; a forced RLS failure fell back to the
  denormalized name with Retry; a 10-minute-old presence row rendered
  “last seen today at 8:04 AM”; offer buttons matched the payer/payee/creator roles and
  the short-balance path showed the top-up action; a failed accept rendered exactly one
  error; the sent, delivered and seen ticks all measured 16×11 with identical paths.

### Limitations / deployment

* There are still no live Supabase or R2 credentials in this checkout, so the migration
  was exercised in PGlite and the two-account presence and real-photo avatar flows were
  emulated with mock rows and mock network responses. Apply
  `supabase/migrations/20261204000000_offers_payer_payee_reviews.sql` to the live
  database and redeploy the `r2-upload` / `r2-download` functions with
  `R2_PUBLIC_BASE_URL` set, then repeat the two-account offer accept, presence and avatar
  upload checks against the live project.
* Temporary QA artifacts (mock auth, mock presence rows, a public `qa-wide.svg`, QA
  scripts and screenshots) were removed or reverted; no test-only code is committed.

## Current pass — disappearing profiles, block direction, offers that pay (2026-12-04, second)

### 1. Every place that loads another person's name or picture

| Screen | Path before this pass | Now |
| --- | --- | --- |
| Chat header (direct) | `from('profiles').select(...)` in `ChatRoom` | `useProfile()` → `get_public_profile` |
| Chat thread sender names (group/channel) | `from('profiles').select('id, full_name')` | `loadProfiles()` (batch RPC) |
| Deals / inbox list | `get_deals_inbox()` (SECURITY DEFINER) | same RPC, plus `primeProfiles()` seeds the shared cache |
| Inbox fallback (no RPC) | `from('profiles').select('*')` | `loadProfiles()` |
| Public profile page | `get_public_profile` RPC | `useProfile()` (same hook) |
| Group members (sheet) | `get_conversation_members()` RPC | same RPC + `primeProfiles()` + shared avatar resolver |
| Chat details page | `get_conversation_details()` RPC | same, block state via `get_block_state` |
| Offer cards | ids only; name taken from the chat header | `peerName` passed from the shared profile |
| Reviews (disabled) | `from('profiles').select(...)` in `ProductDetails` | `loadProfiles()` + `getCachedProfile()` |
| Orders / order details | no other-person name or picture is rendered | unchanged |
| Admin screens | `select('*')`, admin-only | unchanged on purpose |

### 2. Root causes

* **"Deleted account".** `public.profiles` is RLS-protected by
  `profiles_self_read: using (auth.uid() = id or is_admin(auth.uid()))` (schema.sql:215).
  A direct PostgREST read of someone else's row therefore returns an **empty set, not
  an error**. `ChatRoom` used `maybeSingle()`, got `data = null, error = null`, and its
  `!p` branch rendered "Deleted account" with no avatar. The inbox kept working because
  `get_deals_inbox()` is SECURITY DEFINER and bypasses RLS — that is the "different
  screens read it through different paths" symptom.
* **Profile page without a picture.** `get_public_profile()` existed, but the deployed
  version predates the identity migration that added `avatar_url`; the page set its
  picture from a field that was not returned, so only the initial rendered. The chat
  header resolved its avatar from the same failed path, while the inbox had a real URL.
* **"Unblock" on an account I never blocked.** Both the profile page and chat details
  decided the state with an ad-hoc `user_blocks` query. The direction and the RLS-empty
  read were indistinguishable from "I blocked them". There was no server-side statement
  of direction.
* **Offers only for the person who started the DM.** `accept_deal()` shipped in
  `20261202030000` hard-coded `if v_deal.buyer_id <> v_uid then 'This offer is not for
  you'`, so the seller could never accept; and the client derived the creator as
  `created_by || seller_id`, so a buyer-created offer looked seller-created and showed
  "Accept & pay" to the wrong person.
* **"Wallet update was blocked — no funds were taken."** This is the real money bug.
  `profiles_guard_self_update()` (20261129000000) restores every column except a short
  editable list **unless** the transaction-local flag `shega.wallet_rpc` is `'1'`.
  `20261202010000_profile_identity.sql` later re-created the same function **without
  that branch** and added `if v_uid <> old.id then return old;`. So
  `accept_deal()`'s `update profiles set balance = balance - amount` was silently
  reverted by the trigger (also because the payer can be the other participant), the
  post-write assertion saw an unchanged balance and raised the message the user saw.
  The guard was doing its job; it had lost the one exemption that the escrow path needs.

### 3. The fix

* **One source of truth.** `public.get_public_profiles(uuid[])` and
  `public.get_public_profile(uuid)` (SECURITY DEFINER, `stable`) return only
  `id, full_name, username, avatar_url, bio, member_id, last_seen_at, is_verified,
  is_deleted`. `last_seen_at` honours the target's `show_online_status` (null = shared,
  false = hidden). Private columns (email, phone, balance, role) are never returned.
  No new row policy was added to `profiles`: column-level grants would break the
  `select('*')` reads of a user's **own** row, and a row policy would expose private
  columns. The RPC is the public surface.
* **One client hook.** `src/lib/profile.ts` owns the cache, the batch load, three
  attempts with 350/700 ms backoff, and the stale-while-revalidate merge (`primeProfiles`
  never lets a null overwrite a known value). `useProfile()` / `useProfiles()` are used by
  the header, the profile page, the inbox and the review list. Only own-profile reads
  remain in `AuthContext` and `EditProfile`.
* **Deleted means deleted.** "Deleted account" appears only when the server returns
  `is_deleted: true` (`profiles.deleted_at`) or a successful response that simply has no
  row and the conversation carries no name. An error keeps the cached/denormalized name,
  shows the skeleton and a Retry (3 attempts happen inside the loader). Presence is
  disabled (`usePresenceLabel(null)`) unless a real, non-deleted profile is loaded, so
  "online" can never sit next to a fallback.
* **One avatar resolver.** `resolveAvatarSources()` accepts an absolute URL, a
  `/storage/v1` path or a bare R2 key, asks for the 128px thumbnail first and returns the
  512px object as `fallbackSrc`; `Avatar` switches to the fallback once on `onError`
  and never caches a failure. The inbox, header, profile, members, thread and reviews all
  go through it.
* **Blocks.** `get_block_state(p_user)` returns `{ i_blocked, they_blocked }` computed
  server-side; both UIs show "Unblock" only for `i_blocked = true`. A block still only
  affects messages/offers — profiles, names and pictures are never hidden by it.
* **Offers by role, from the offer only.** `src/lib/offerActions.ts` is the single
  decision point: `payer_id || buyer_id`, `payee_id || seller_id`,
  `created_by || payee_id || seller_id` (legacy rows were seller-created), compared with
  my id. The card label is from my point of view ("Your offer to …" / "Offer from …",
  "You pay ETB …" / "You receive ETB …") and the old "from buyer/seller" text is gone.
* **Money path.** `accept_deal()` is re-created with the payer/payee model, a symmetric
  participant check (either conversation column), creator-cannot-accept, expiry check,
  row lock, one debit of the **payer**, one escrow `lock`, one `wallet_transactions`
  debit, one order mirror and an idempotent `already_paid` result. It uses the same
  approved mechanism as escrow release/refund: `set_config('shega.wallet_rpc','1',true)`
  and then the profile update — no new direct wallet write path was invented, and the
  client never writes balances. `20261204010000_public_profiles_offer_roles.sql` restores
  the exemption in the guard (before the "other row" rule) while keeping the 30-day
  username rule, the column freeze and the owner-only rule intact.

### 4. Verification (real rows, two accounts)

PGlite, applying `20261202030000`, `20261204000000` and the new
`20261204010000` on a schema that reproduces `profiles` RLS, `user_presence`,
`user_blocks`, escrow and wallet tables. A = buyer who started the DM, B = seller.

*Profiles / RLS / blocks*

* As role `authenticated`, a direct `select` on `profiles` returned **0 rows** for the
  other person and only the own row; `get_public_profile(B)` returned
  `{"id":…,"full_name":"Beki Seller","username":"beki","avatar_url":"avatars/beki-512.webp",…}`.
  The empty read is exactly what used to become "Deleted account".
* Batch returned the same row; a missing id returned
  `{"error":"Profile not found","not_found":true}`; public keys were exactly
  `id, bio, username, full_name, member_id, avatar_url, is_deleted, is_verified, last_seen_at`
  (no email/phone/balance/role).
* Privacy: `show_online_status = false` → `last_seen_at: null`; `null` → timestamp
  present. `deleted_at` set → `is_deleted: true`.
* Blocks with only B→A in `user_blocks`: A sees `{i_blocked:false, they_blocked:true}`,
  B sees `{i_blocked:true, they_blocked:false}` — so B gets "Unblock" and A gets "Block".

*Offer matrix* (balances A:B before → after; buttons come from the tested
`offerView()` used by the card)

| # | Row (creator / payer / payee) | Buttons A | Buttons B | Balances | escrow / ledger / orders |
| --- | --- | --- | --- | --- | --- |
| 1 | A / B / A, A created as seller | Waiting, Cancel | Accept & pay 100, Counter, Decline | 1000:1000 → 1000:900 | 1 / 1 / 1 |
| 2 | B / A / B, B created as seller | Accept & pay 50, Counter, Decline | Waiting, Cancel | 1000:1000 → 950:1000 | 1 / 1 / 1 |
| 3 | A / A / B, A created as buyer | Waiting, Cancel | Accept, Counter, Decline | 1000:1000 → 970:1000 | 1 / 1 / 1 |
| 4 | B / B / A, B created as buyer | Accept, Counter, Decline | Waiting, Cancel | 1000:1000 → 1000:980 | 1 / 1 / 1 |
| 5 | B counters A: B / B / A, A accepts | Accept, Counter, Decline | Waiting, Cancel | 1000:1000 → 1000:910 (90) | 1 / 1 / 1; original `superseded` |
| 5b | A counters B: A / A / B, B accepts | Waiting, Cancel | Accept, Counter, Decline | 1000:1000 → 930:1000 (70) | 1 / 1 / 1; original `superseded` |
| 6 | decline by payee, then by payer | — | — | unchanged 1000:1000 | statuses `declined` / `declined` |
| 7 | double tap on accept | — | Accept & pay 100 ×2 | 1000:1000 → 1000:900, second tap no change | 1 / 1 / 1; second call `already_paid` |
| 8 | payer B has 5 ETB for a 100 offer | — | Accept & pay 100 + Top up | 1000:5 → 1000:5 | 0 / 0 / 0; offer stays `pending`, error "The payer does not have enough balance yet" |
| 9 | expired offer | — | — | unchanged | status `expired`, "This offer expired. Ask for a new one." |
| guard | live guard vs fixed guard | — | Accept & pay 15 | live: error `Wallet update was blocked — no funds were taken. (code=WALLET_GUARD)`, balance unchanged; fixed: paid, 1000:985 | live 0/0/0 → fixed 1/1/1 |

The nine cases plus the legacy/no-payer fallback were also asserted against the real
`offerView()` module (14 checks, all matching), including that a creator never receives
Accept/Accept & pay and a payee never receives Accept & pay.

`tsc --noEmit` and `vite build` both pass.

### 5. Limits / deployment

* There are no live Supabase or R2 credentials in this checkout, so the two-account
  checks ran against PGlite rows and the real RPC source, not a hosted project, and the
  360/430 browser pass was not repeated. Apply
  `supabase/migrations/20261204010000_public_profiles_offer_roles.sql` after
  `20261204000000` and redeploy `r2-upload`/`r2-download` with `R2_PUBLIC_BASE_URL`,
  then repeat one offer acceptance and one profile open per direction on the live
  project.
* `get_public_profiles` is the new batch endpoint; until the migration is applied the
  client falls back to the single `get_public_profile` call (three retries), which keeps
  the app working on the current deployment.
* Admin screens still read full profile rows; that is intentional and admin-only.

---

## Current pass — the header that says "Deleted account" before it knows, and money that says "Sent!" without moving

### 1. "Deleted account" on the first paint of a chat

Root cause: the chat header decided a person was deleted from a **negative** test —
`!profile && !loading && !error` — evaluated while the conversation row was still
loading. On a cold open `otherId` is `null` (it comes from `conv.buyer_id/seller_id`),
so `useProfile(null)` reports `loading: false`, the negative test is instantly true and
the header renders "Deleted account" and an empty avatar. The conversation row then
arrives with the real profile, which is why the name and picture "appear perfectly"
a moment later. The same negative test also turned any exhausted retry into a
deletion.

Fix — deletion is now only ever proven, never inferred from absence:

* `useProfile()` exposes `settled`, true only after a *successful* server answer (or a
  cache hit) for that id. A pending read and a failed read are both `settled: false`.
* The header test is `otherProfile?.is_deleted === true || (otherId && settled &&
  !otherProfile && !error && !denormName)`. No id, a pending load or an error can no
  longer produce "Deleted account".
* While nothing real is known the header shows the same skeleton it already used,
  instead of the wrong label: `headerLoading` is true whenever there is no profile, no
  denormalised name, no proof of deletion and no error.
* A failed read keeps a neutral "Shega user" and the existing **Retry** button, so a
  real account is never relabelled deleted.

### 2. The missing profile picture

Two separate causes, both in the avatar path:

* `resolveAvatarSources()` resolved the signed URL **once**. Edge-function cold starts
  and transient network failures returned `null`, the screen kept `avatar = null`, and
  the picture never appeared until a full remount. It now retries the resolve three
  times with backoff (300 ms, 600 ms) and, as before, never caches a failure. The
  thumbnail is tried first, the original second.
* The chat header kept the *previous* person's resolved avatar state across a person
  switch. It now clears `avatarUrl`/`avatarFallback` whenever `otherId` changes, and
  only then, so staying in the same thread never blinks back to initials.
* `loadProfiles()` no longer burns three retries plus a second of backoff on every
  screen when the batch RPC is not deployed (`PGRST202`/`42883`): it remembers that
  once and goes straight to the single-profile RPC.

### 3. A transfer that said "Sent!" and moved nothing

Root cause: `Wallet.tsx` called `supabase.rpc('send_p2p_money', ...)` — and **that
function was never defined by any migration in this repo**. The live copy returned
`{ success: true }` while `profiles_guard_self_update()` silently reverted the balance
write (exactly the bug that made escrow "accept & pay" fake its success in
`20261129000000`), and the screen trusted only `data.success`. There was also no
confirmation step, so nobody could see who the money was going to.

New migration `supabase/migrations/20261204020000_p2p_transfers.sql`:

* re-asserts the wallet-guard exemption (trusted `shega.wallet_rpc`), keeping the
  "other user's row cannot be written by a client" rule;
* `wallet_p2p_transfers` — one receipt row per transfer, unique on
  `(sender_id, request_id)` so a double tap returns the original receipt instead of
  debiting twice. Clients can read their own rows and nothing else; insert/update/delete
  are revoked from `anon`/`authenticated`;
* `resolve_transfer_recipient(text)` — accepts `@username`, email, 6-digit Shega ID or
  uuid and returns **only** id, full name, username, member id, avatar and `is_self`.
  No email, no wallet, no role. Deleted and disabled accounts are refused;
* `send_p2p_money(text, numeric, text, uuid)` — drops any old copy of that name first,
  then one atomic SECURITY DEFINER call that locks both wallets in id order, re-checks
  the resolved recipient, re-checks the balance under the lock, moves the money, writes
  two `wallet_transactions` rows, a receipt and a notification, and **raises unless
  both balances actually changed**. Any failure rolls the whole call back.

`Wallet.tsx` is now a two-step flow:

1. **Details** — recipient (username, email or Shega ID), amount, optional note,
   available balance. It only looks the person up here.
2. **Confirm transfer** — avatar, display name, `@username`, `ID 210678`, amount, fee,
   note, total and balance after, plus "sent immediately and cannot be reversed".
   Tapping *Confirm & send …* is the only place money moves, and it reuses one
   `crypto.randomUUID()` request id.

"Sent" is only shown when the RPC returns `success: true`, which it returns only after
the balance check passed. On an unmigrated database the modal now says
"Transfers are temporarily unavailable. No money was sent." instead of failing quietly.
The wallet activity list also labels the new rows ("Sent to @bob", "Received from @alice")
instead of "Wallet debit"/"Wallet credit".

Escrow release, refund and dispute behaviour are untouched.

### 4. Verification (real rows)

`node .verify/transfer.mjs` runs the actual migration file in PGlite with
`auth.uid()` driven per user and RLS live on `profiles`. **All 30 checks pass**, notably:

| Check | Result |
| --- | --- |
| `@BOB` resolves (case-insensitive) | found, id = Bob |
| lookup returns no email / wallet field | keys are id, found, is_self, username, full_name, member_id, avatar_url |
| lookup by Shega ID / by email | both resolve to Bob |
| disabled account | refused |
| transfer 100 ETB | Alice 1000 → **900**, Bob 0 → **100**, Bob withdrawable +100 |
| ledger | exactly two rows: debit 100 for Alice, credit 100 for Bob |
| receipt / notification | 1 receipt, receiver notified |
| replay with the same request id | `duplicate: true`, balances still 900 / 100, still 1 receipt |
| insufficient / self / unknown / disabled / 0 / negative | all refused, no money moved |
| Bob pays Alice by member ID 25 | Bob 100 → 75, Alice 900 → 925 |
| client sets own balance to 999999 | **stays 925** (wallet protection intact) |
| client zeroes another wallet | **stays 75** |
| client inserts a transfer receipt | blocked |

`tsc --noEmit` and `vite build` both pass.

### 5. Limits / what still has to happen on the live project

* This checkout has **no Supabase or R2 credentials** (`.env` is absent), so the new
  migration has **not** been applied to the hosted database and the transfer was not
  exercised against production rows. Apply, in order,
  `20261204000000` → `20261204010000` → `20261204020000`, then run one real 10 ETB
  transfer between two accounts and confirm: sender −10, receiver +10, one
  `wallet_p2p_transfers` row, two `wallet_transactions` rows.
* I did not open the app in a browser this pass, so the new two-step send sheet and the
  header skeleton were verified by type-check, build and the SQL harness — not visually.
  The 360 px / 430 px light/dark pass from the previous section still applies unchanged;
  the send sheet reuses the existing modal shell, so its size behaviour should match.
* Until `20261204020000` is applied the send modal will correctly refuse with
  "Transfers are temporarily unavailable. No money was sent." rather than fake success.

---

## Pass 4 — the picture that never loaded, and an offer where one person bought from themselves

### 1. "Still no pfp" — the profile behind a direct chat never asked for the picture

Root cause, and it was not the avatar pipeline:

* `get_chat_details()` returned the person's picture in `other.avatar_url`, but
  `ChatDetails.tsx` (the screen titled **Profile** that opens from a chat) drew
  `details.avatar_url` — the *conversation's* photo. Every direct conversation has
  `avatar_url = null` (only groups and channels have a room photo), so this screen
  could not show a picture for anybody, even though the shared profile cache had the
  correct URL. The previous pass fixed the chat header and `/u/:id`; this one screen
  still read the wrong field.
* The same payload had no `is_verified`, so a verified account could not show a badge
  anywhere on this screen.

Fix:

* `get_chat_details()` now returns `other.is_verified` and `members[].is_verified`, and
  its top-level `avatar_url` for a direct chat resolves to the person's photo (an older
  deployment still returns the correct picture too).
* `ChatDetails.tsx` resolves `other.avatar_url` first, keeps `fallbackSrc` (thumbnail →
  original) and clears both when the peer changes. `UserProfile.tsx` gained the same
  badge, next to the name.
* Verification is one server rule, `profile_is_verified(profiles)`:
  `profiles.verified_at` when that column exists, otherwise the two official usernames.
  Both `get_public_profiles` and `get_chat_details` use it, so the badge cannot disagree
  between screens. The client still falls back to `isVerifiedUser(username)` for a
  deployment whose payload predates the flag.
* Bio was already rendered on both profile screens from the same payload; it is now
  covered by the harness so it cannot silently disappear again.

### 2. Custom offer — "I'm selling" made the seller the buyer and the payer

Root cause:

* `create_deal_offer()` wrote the chosen side to `payer_id`/`payee_id` but still copied
  `buyer_id`/`seller_id` from **the conversation**. Those columns only mean "who opened
  the DM", not "who is buying". A person who chose *I'm selling* could therefore be
  `buyer_id` on their own offer.
* The deal card read `buyer_id`/`seller_id` for its buttons and `payer_id`/`payee_id`
  for its money labels. With the two disagreeing, one person was shown as seller and
  buyer at once: they got the product, got the money, and were the only one offered
  **Release funds** — the "who releases the fund" confusion. Nobody else could release.
* The linked-product dropdown always listed the conversation's seller products, which
  is the wrong catalogue when the person is buying.

Fix:

* The side picked in the composer is now the only source of truth. `buyer_id` = the
  payer, `seller_id` = the payee, for every new offer. A linked product must belong to
  that offer's seller, and the dropdown now lists the seller's products for the chosen
  side (and resets when the side changes).
* Normalisation for existing rows: **pending** offers (no money moved) are re-pointed to
  their payer/payee; **funded** rows keep the `buyer_id → seller_id` pair their escrow
  money actually moved against and their payer/payee labels follow that pair. Release,
  refund and dispute behaviour is unchanged — the same server functions authorise and
  settle the same pair as before.
* `DealPanel` uses the shared `offerView()` for delivery and release: **the seller
  (payee) marks delivered, the buyer (payer) releases**, whichever side created the
  offer. The card now says so in words ("You deliver — X releases the money from
  escrow once they confirm" / "Only you can release. X receives the money"), and the
  composer explains the chosen side under the toggle.
* The offer list no longer filters on one fixed buyer/seller orientation, so an offer
  created from the seller side stays visible.

### 3. Verification (real rows)

`node .verify/offer_sides.mjs` applies the real migration file in PGlite. **All 22
checks pass**, including:

| Check | Result |
| --- | --- |
| Legacy pending offer (buyer/seller = conversation) | re-pointed to payer Bob / payee Alice |
| Legacy funded offer | keeps the pair the money moved against; labels follow it |
| Alice chooses "I'm selling" | Alice = seller **and** payee; Bob = buyer **and** payer |
| Same person selling and buying | impossible: seller ≠ payer ≠ buyer |
| Bob chooses "I'm selling" | Bob seller/payee, Alice buyer/payer |
| Alice chooses "I'm buying" | Alice buyer/payer, Bob seller/payee |
| Product link | seller's own product accepted, the other person's refused |
| Direct-chat profile | returns the other person's `avatar_url`, bio, `is_verified: false` |
| Official account | `is_verified: true` with the picture still present |

Also re-ran `node .verify/transfer.mjs` (30/30, no regression), `tsc --noEmit` (0) and
`vite build` (0).

### 4. Limits / what still has to happen on the live project

* No Supabase or R2 credentials in this checkout, so the new migration
  `20261204030000_offer_sides_and_verified_profile.sql` is **not applied** to the hosted
  database. Apply it after `20261204020000`; pending offers and the direct-chat profile
  payload only change once it runs. Until then the screen still reads the old payload
  (picture only from the conversation's null photo on that screen) and the offer bug
  persists on the live project.
* The badge is a server flag: an account is verified when `profiles.verified_at` is set,
  or when its username is one of the official two. There is no admin UI for
  `verified_at` in this change.
* Not verified visually: no browser pass this turn. The profile header, badge and offer
  composer were checked by type-check and build, not by pixels.

---

## Pass 5 — wallet actions, seen marks, and a profile that reads properly

Seven small fixes, all in the client except one new token pair. Nothing about escrow,
refunds, disputes or wallet protection was touched.

### 1. Wallet: Deposit and Send are now visible actions

* **Root cause.** Two surfaces call themselves "the wallet". `/wallet` already had three
  buttons, but the wallet card on **You** (`Profile.tsx`) only offered *Top up* and
  *History* — so Send was genuinely missing there, and "Top up" never read as Deposit.
  The Send sheet also had no height cap, so on a short screen the `Confirm & send`
  button could sit below the fold.
* **Fix.** The wallet card is now `Deposit / Send / History`, deep-linking to
  `/wallet?action=deposit` and `/wallet?action=send`; `Wallet` reads `action` and opens
  that sheet. On `/wallet` the three actions are `Deposit / Send / Withdraw`, all 60px
  tall with aria-labels, and *Top Up* is renamed *Deposit* ("Deposit to Wallet").
  The Send sheet is `max-h-[92vh] overflow-y-auto` with a safe-area bottom pad, so the
  send button is always reachable.

### 2. Read state: no more double ticks

`MessageTicks` (one tick = sent, two ticks = delivered *and* seen, at two opacities) is
replaced by `MessageStatus`:

| State | Mark |
| --- | --- |
| pending | faded single tick ("Sent") |
| delivered | solid single tick ("Delivered") |
| seen, direct chat | the recipient's own 16px photo beside the time, ring on brand |
| seen, room / no photo | small eye icon ("Read") |

The photo comes from the same header avatar already resolved for the conversation, so
nothing new is fetched and there is no flicker.

### 3. Profile text realigned

`UserProfile` was a fully centred stack (avatar, name, handle, ID chip, bio), which
ragged every line of a multi-line bio. It is now a left-aligned identity row — 88px
photo, then name + blue badge, handle and ID chip on one axis — with the bio starting
at the same left edge and no centre column.

### 4. Verified badge is blue

New tokens `--verified` / `--verified-solid` (light `32 94 178` / `37 99 235`, dark
`128 174 255` / `47 107 224`) and `verified` / `verified-solid` colour utilities. Every
user-facing `BadgeCheck` — profile, chat details, chat header, room member rows, deals
inbox — now uses them instead of the brand green.

### 5. First-message art

The `Sparkles` (AI-looking) glyph on an empty direct chat is replaced by
`ChatKickoff`: two overlapping chat bubbles (brand→info gradient, token surface) with a
spark, drawn as inline SVG on a token gradient tile. It also removes the "this chat has
an AI assistant" impression. Rooms keep their `Users` tile.

### 6. Bios are clamped

New `ExpandableBio` (word limit 28 by default) renders a `…` preview plus **Read more**
/ **Show less**. Used on the public profile and in chat details. A 5,000-word bio is now
three lines with a toggle instead of the whole page.

### 7. Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 6.01s`).
* Built CSS contains all four `--verified` values and the `.text-verified` utility.
* Not verified visually: no browser pass and no live session in this checkout, so the
  seen-avatar mark, the new kickoff art, the 360/430 layouts and light/dark contrast of
  the blue badge were checked by compile only.

## Pass 6 — profile centred on the screen axis, X-style verified seal

Reported from the phone: on the public profile the name/handle/ID looked off the centre
of the screen, the verified badge was an outline (the inside was not blue), and in the
chat header the badge was too small.

### Root causes

1. **Off-centre profile text.** The identity row is a centred flex row, so the *group*
   (name + badge) was centred — the badge's width pushed the name itself about 13px to
   the left of the screen axis, while the avatar, handle and ID chip sat dead centre.
   Nothing was mis-typed; the badge was simply counted as text.
2. **Hollow badge.** `BadgeCheck` is a stroke icon. `text-verified` only coloured the
   outline, so the seal's interior stayed transparent (the canvas showed through) on the
   profile and chat details, where no `fill` was passed. Where a fill *was* passed, the
   single `color` prop also painted the tick, so the check and the seal shared one colour.
3. **Small header badge.** The chat header used `size={14}` next to a 17px semibold name,
   which reads as a speck on a 360px screen.

### Fixes

* `UserProfile.tsx` — the header is one centred column again (avatar 92px, name, handle,
  ID chip, bio all on the same centre line). The name row carries an invisible `h-5 w-5`
  spacer on the left, exactly the badge's box, so **the text** is centred and the badge
  hangs to its right instead of displacing it. Bio renders centred through
  `ExpandableBio` (clamp and Read more unchanged).
* New `src/components/ui/VerifiedBadge.tsx` — a single SVG seal: filled scalloped badge
  (`--verified-solid`, X blue `29 155 240`) plus a white (`--on-brand`) check. A fill can
  no longer be missing and the tick can never match the seal. One component replaces
  every `BadgeCheck` for people: public profile (20px), chat details (20px), chat header
  (18px, was 14px), room member rows (15px), deals inbox rows (15px) and the inbox
  action sheet (16px).
* `index.css` — `--verified-solid` is now X blue `29 155 240` in both themes;
  `--verified` (text-safe tone) stays for any outline use.

### Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 6.98s`).
* Built CSS contains `--verified-solid: 29 155 240`; the badge SVG ships in the app chunk.
* Not verified visually: no signed-in browser session here, so the centred name against a
  long name, the seal at 18px on a 360px header, and dark-mode contrast of `#1D9BF0` were
  compiled but not seen.

---

## Pass 7 — Chat receipts the way Instagram and TikTok do them

### What was wrong

The thread drew a receipt *inside every outgoing bubble*: a faded tick while sending, a
solid tick once stored, and the recipient's little avatar (an eye in rooms) when read.
That is WhatsApp grammar, not Instagram/TikTok grammar, and on a phone the 10px tick
next to the clock was unreadable anyway — the screenshot showed a green bubble with a
white blob at the corner and no words to explain it.

### Fix

One receipt line, under the **newest message you sent**, in plain words:

* still uploading → `Sending…`
* stored, not yet read → `Sent just now`
* the other side opened the thread → `Seen just now` (brightened a step)
* once the minute has passed the clock replaces "just now" (`Sent 9:49 PM`,
  `Seen 9:49 PM`), so the line never lies about time.
* rooms have many readers, so a room only ever says `Sent …`.

### Root cause, precisely

`MessageStatus` was mounted per message (`state={pending ? 'sent' : is_read ? 'seen' :
'delivered'}`) and encoded the state as an icon shape. Nothing was broken in the data —
`messages.is_read`, `mark_conversation_read` and the realtime `UPDATE` handler all
already worked; the *presentation* had no words. `ChatRoom.tsx` now derives
`lastMineId` (the last message whose `sender_id` is yours) and renders a single
right-aligned `<span>` beneath that row. `MessageStatus` is deleted, along with its
`Eye` import and the avatar-in-bubble markup; the bubble keeps only its clock.

### Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 6.54s`).
* `grep` confirms no `MessageStatus`/`Eye` references remain in `ChatRoom.tsx`.
* Not verified live: no signed-in session in this checkout, so the label was compiled,
  not seen against real read receipts.

---

## Pass 8 — Inbox previews: receipts for mine, counted arrivals for theirs

### What was wrong

The Deals list repeated the raw message for every row, prefixed with `You: ` when the last
message was mine. So the sender's own row said "You: Huh" and gave no clue whether it
had been read, and a burst of arrivals was indistinguishable from a single one.

### Fix (`DealsInbox.tsx`)

The preview line now follows the same Instagram/TikTok grammar as the thread:

* **Last message is mine (direct chat)** → the receipt, not the words: `Sent just now`,
  flipping to `Seen just now` when `messages.is_read` turns true. Once the minute passes
  the "just now" drops (the clock is already on the right).
* **Last message is mine (room)** → `Sent` only. A room has many readers, so "Seen"
  would claim more than one read proves.
* **Theirs, 1 unread** → the exact message, unchanged.
* **Theirs, 2–3 unread** → `2 New messages`, `3 New messages`, bolded.
* **Theirs, 4+ unread** → `4+ New messages`, bolded (no more counting).
* **Already read** → the ordinary snippet, as before.

### Root cause

`get_deals_inbox` returns `last_message`, `last_sender_id` and `unread_count` but no read
flag, and the page printed `last_message` unconditionally. The page now derives
`previewLine(chat, user.id)` and fills the missing bit with one batched query for the
conversations whose last message is mine (first row per conversation wins); rows that
fall back to the client path already carry `is_read` from their own message select. The
existing realtime `messages` subscription reloads the inbox, so `Sent` flips to `Seen`
live without a refresh.

### Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 6.39s`).
* No `You: ` prefix remains anywhere in `src/`.
* Not verified live: the batched read-flag query and the counts were compiled, not seen
  against real rows (no signed-in session here).

---

## Pass 9 — Receipts are relative, and "Seen" measures the read

### What was wrong

Two separate faults made the receipt lie:

1. **The wrong moment.** A message sent at 8:07 and opened at 8:53 still read
   `Seen 8:07 PM`, because the label was formatted from `messages.created_at` — the
   send time — and nothing anywhere recorded *when* it was read.
2. **The wrong shape.** After the first minute the label switched to a clock reading.
   A clock can never tell you whether the other side just opened the thread or opened
   it an hour ago, so the one thing a receipt exists to answer was the one thing it
   could not answer. The Deals rows had the same problem: bare `Sent` / `Seen`, with no
   sense of how long ago, and never updating while the screen stayed open.

### Fix

* **`supabase/migrations/20261204040000_message_read_at.sql`** — adds
  `messages.read_at` and stamps it (`coalesce(read_at, now())`) inside
  `mark_conversation_read`, the only place a message becomes read. Additive and
  idempotent; already-read rows are backfilled to `created_at`. The client reads the
  column through `select('*')`, so an un-migrated database still works and simply falls
  back to the send time rather than breaking.
* **`src/lib/chat.ts` — `timeAgo(iso, now)`** — one relative formatter:
  `just now` → `4 min ago` → `3 hours ago` → `2 days ago`. Never a clock.
* **`src/lib/useNow.ts`** — a shared ticking clock (30 s, plus an immediate tick when
  the app returns to the foreground), so a label cannot freeze at the moment it painted.
* **`ChatRoom.tsx`** — the single receipt line under the newest own message now reads
  `Sent just now` / `Sent 4 min ago`, and once read `Seen 2 min ago` measured from
  `read_at` (falling back to `created_at` while the migration is not applied). Rooms
  keep saying `Sent …` only. The per-bubble clock is untouched.
* **`DealsInbox.tsx`** — `previewLine(chat, now, me)` returns `Sent <ago>` /
  `Seen <ago>` for my own last message, where `Seen` is measured from `last_read_at`,
  filled by the same batched query that already fetched `is_read` (and by the fallback
  message select). Rows re-render on the shared clock, so an open inbox counts up
  instead of sitting on a stale word. The exact-text / `N New messages` /
  `4+ New messages` arrival grammar is unchanged.

### Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 7.29s`).
* `grep` confirms no `sentLabel` reference remains (the room branch folded into the
  read/sent ternary).
* Not verified live: no signed-in session and no database credentials in this checkout,
  so the relative labels, the ticking clock and `read_at` were compiled, never watched
  on a device. **The behaviour change depends on migration
  `20261204040000_message_read_at.sql` being applied**; until then "Seen" counts from
  the send time.

---

## Pass 10 — Sending jumps to the newest message, scrolling keeps the keyboard, typing dots

### What was wrong

Three separate faults in `ChatRoom.tsx`, all in the thread's own scroll handling:

1. **Sending while scrolled up left you where you were.** The auto-scroll effect only
   pinned to the bottom when the reader was already within 280 px of it
   (`scrollHeight - scrollTop - clientHeight < 280`). That guard exists so an incoming
   message does not yank a reader away from history — but it was applied to *my own*
   send too, so a message sent from the top of the thread appeared off-screen below.
2. **Tapping the input moved the thread.** `onFocus` called `pinToLatest()` immediately,
   and the keyboard-open effect called it again unconditionally, so simply focusing the
   box scrolled the conversation to the bottom. The jump up was the list's content
   moving under the finger, not a page pan.
3. **Any scroll closed the keyboard.** The message list had
   `onPointerDown={() => document.activeElement.blur()}`. A `pointerdown` fires on the
   first frame of a swipe, so scrolling the history blurred the input and dismissed the
   keyboard before the scroll even began.

### Fix

* **Sending always returns you to the newest message.** `sendMessage()` sets a
  `forcePin` ref before it appends the optimistic bubble; the scroll effect treats
  `forcePin` like the first load, pins to the bottom and clears the flag. Incoming
  messages keep the old "only if you were near the bottom" rule, so history is still
  never yanked away.
* **Focus no longer scrolls.** The `onFocus` handler was removed from the composer and
  the input. The keyboard-open effect now only pins when the reader was already reading
  the newest messages (same 320 px band); a reader scrolled up stays exactly where they
  were. The composer keeps its own `focus({ preventScroll: true })` calls on send.
* **Scrolling keeps the keyboard.** The blur is now decided on `pointerup`: the
  `pointerdown` position and time are recorded, and the input is blurred only if the
  pointer moved under 8 px and lifted within 400 ms — a tap, never a swipe or a flick.
  `pointercancel` clears the record.
* **Typing indicator, Instagram/TikTok grammar.** `ChatRoom.tsx` joins the thread's
  existing realtime channel with a `broadcast` listener for event `typing`
  (`{ user_id, typing }`). The composer emits one throttled ping per 1.5 s burst of
  keystrokes and a `typing: false` 2.5 s after the last character (also on send, on an
  emptied box, and on unmount), so the dots never hang. The receiver keeps the flag for
  4 s as a watchdog, clears it the moment the message actually arrives, and renders
  three bouncing dots in a received-side bubble where the next message will land —
  no avatar, no text, direct chats only. The indicator scrolls into view only for a
  reader already at the bottom.
* **`src/index.css` — `.typing-dots`** — three 7 px `--muted` dots on a 1.2 s staggered
  `typing-bounce` keyframe, with a static reduced-motion fallback. Design tokens only.

### Checks run

* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 8.73s`).
* Not verified on a phone: no signed-in session and no browser in this checkout, so the
  jump-to-latest on send, the keyboard staying up during a scroll, the focus position and
  the typing dots were compiled, not watched. Typing uses Supabase Realtime broadcast on
  the thread channel that already exists — no migration needed.

## Pass 11 — Replies, reactions, and emoji that are not Android's

Requested: reply and reactions on a message, the way TikTok and Instagram do it — double
tap for ❤️ — and no Android emoji.

### Cause

Nothing existed. `messages` had no parent pointer, there was no reaction table, the bubble
was a plain `<div>` with no gesture handling, and every emoji in the chat (the composer
picker, and any emoji sent in a message) was drawn by the device font — Android's own art
on Android, Apple's on iOS, so the same thread looked like two different apps.

### Fix

* **`supabase/migrations/20261206000000_message_reply_reactions.sql`**
  * `messages.reply_to_id` (self-reference, `on delete set null`) + index.
  * `message_reactions` — `(message_id, user_id)` primary key: one emoji per person per
    message, which is exactly what makes a double-tap toggle instead of stacking hearts.
    RLS read policy scoped through the existing `messages` policy, no write policies,
    `replica identity full` so realtime `DELETE` events carry the row, and the table is
    added to the `supabase_realtime` publication.
  * `send_chat_message(uuid, text, uuid default null)` — the two-argument signature is
    **dropped**, not overloaded, so an old call can never become ambiguous. A quote is
    accepted only when the quoted message belongs to the same thread.
  * `react_to_message(uuid, text)` — validates membership, upserts the emoji, and deletes
    it when the same emoji is sent again.
  * Escrow, refunds, disputes and wallet protection are untouched.
* **Gestures on the bubble** (`ChatRoom.tsx`): `pointerdown` starts a 420 ms hold →
  haptic tick → reaction tray; `pointermove > 10 px` cancels it, so scrolling the history
  never opens anything. A quick second `pointerup` on the same bubble within 320 ms is
  the double-tap: the ❤️ bursts over the bubble (`reaction-burst`) and toggles through the
  same `react_to_message` RPC. Right-click opens the same tray on desktop. The bubble
  `stopPropagation`s, so handling a message no longer blurs the composer or drops the
  keyboard.
* **Reply**: the tray's Reply button sets the quoted message and focuses the input; the
  composer grows a strip reading "Replying to <name>" with the message text and an ✕.
  The sent bubble carries a quoted block (accent bar, sender, one truncated line) and the
  quote is tappable: it scrolls the original into view and flashes it once (`msg-flash`).
* **Reactions on the bubble**: a small clustered pill under the bubble, one chip per
  emoji with a count when several people chose it, so a reaction is visible without
  opening anything. Realtime `message_reactions` inserts, updates and deletes merge into
  the thread live; a failed RPC reloads the truth instead of leaving a reaction nobody
  else can see.
* **Emoji art** (`src/components/ui/Emoji.tsx`, `public/emoji/*.png`): 24 emoji from
  Microsoft's Fluent 3D set (MIT), 256 px PNGs, shipped with the app — the same picture on
  Android, iOS and desktop instead of the system font. `Emoji` renders the art and falls
  back to the platform glyph if a file ever fails to load; `EmojiText` swaps the same art
  inline inside message text. The composer picker and the reaction tray share one set
  (`EMOJI_SET`, `QUICK_REACTIONS`), and the tray chips breathe continuously
  (`emoji-wiggle`), with a static reduced-motion fallback. App-wide still uses design
  tokens; the artwork itself is an image asset, not a colour.
* **Copy kept**: long-press used to be how text was selected, so the tray also offers
  Copy — the system selection handles would otherwise fight the tray.
* **Older database stays working**: if `send_chat_message` rejects the third argument
  (migration not applied yet), the send retries without the quote instead of failing, and
  a missing `message_reactions` read simply shows no reactions.

### Checks run

* `.verify/reactions.mjs` (PGlite, real Postgres) → **17/17 PASS**: migration applies,
  reply stored, a quote from another thread rejected, outsider cannot post, react, switch
  emoji, re-send the same emoji to remove it, outsider and signed-out cannot react, a
  missing message is a clean error.
* `tsc --noEmit` → exit 0.
* `vite build` → exit 0 (`✓ built in 6.75s`), 24 emoji files copied into `dist/emoji`.
* Not verified on a device: no signed-in session and no browser in this checkout, so the
  hold gesture, the double-tap burst, the tray, the reply strip, the quoted block, the
  flash-on-jump and the live reaction merge were compiled, not watched. **The migration is
  not applied to the live database from here** — until it is, replies send without their
  quote (silent fallback) and reactions cannot be saved.

---

## Pass 12 — reply block, inline timestamp, swipe-to-reply

The screenshots from the phone showed three specific things: the quoted block read like a
floating chip instead of Telegram's quote, every bubble carried the clock on a third row
(so "No" was three lines tall), and replying needed the long-press tray even though a
sideways drag is the gesture everyone already knows.

### 1. The quote block is Telegram's, not a chip

**Cause.** The quoted block was `max-w-[240px]`, shrink-wrapped to its own text, with the
accent bar as a separate 28 px pill inside the padding and a 12 px corner radius. It never
shared the bubble's width, so a two-word quote looked like a badge floating above the text.

**Fix.** One inset block the full width of the bubble: a 3 px bar flush down the whole left
edge (`items-stretch`, so the bar is exactly the block height), radius 7 px, `bg-fg/[0.06]`
on received bubbles and `bg-onbrand/15` on your own, the sender name in the accent colour
(`text-[11.5px] font-semibold`, white on your own bubble) and one truncated preview line
under it. `max-w-[240px]` is gone; the bubble's own `max-w-[75%]` caps a long quote, so the
quote and the message share one right edge — exactly the Telegram shape.

### 2. The clock no longer adds a row

**Cause.** The timestamp was its own `flex justify-end` row under the text with
`mt-0.5`. Every bubble was at least text + one line of clock + 2 px, which is why a
one-word "No" came out three lines tall.

**Fix.** The timestamp is now a `float-right` span **inside** the text paragraph, with
`mt-[5px] ml-2` and tabular numerals, so it sits on the last line of the message and the
bubble stays one line tall. Floats are placed at the end of the inline flow, so a short
message shows `No   10:19 PM` on one line, a wrapped message puts the clock at the
bottom-right of its last line, and only when that line is full does the clock drop to a
line of its own — the same rule Telegram and iMessage use. Nothing was removed: the time
is still in every bubble.

### 3. Swipe a bubble to the right to reply

**Cause.** Replying required the long-press tray (`Reply` button), so it was two gestures
and a menu away.

**Fix.** A second touch gesture on the same handlers, decided on `pointerup` so it can
never fire by accident:

* `startPress` also records the bubble element and a "swipe not engaged yet" flag.
* `movePress` engages only when the finger has moved **12 px to the right** and further
  horizontally than vertically. Until then the old rule stands (more than 10 px of motion
  cancels the press), so scrolling the history still scrolls and a hold still opens the
  tray — engaging a swipe clears the pending long-press timer.
* The bubble is translated through the DOM (`style.transform`) rather than React state,
  so the drag never re-renders the thread at 60 fps; it is clamped to 88 px with the reply
  arrow behind it fading in (`opacity = dx / 56`).
* Past 56 px on `pointerup` the bubble springs back (`transform 160ms cubic-bezier(.22,1,.36,1)`),
  it buzzes once and the message is quoted in the composer with the input focused; short of
  it the bubble springs back and nothing else happens. `pointercancel` restores it too.
* A mouse drag is excluded (`pointerType === 'mouse'`) — that is text-selection territory on
  desktop — and a pending bubble (no server id yet) can never be quoted by a swipe.
* `touch-pan-y` on the bubble lets the browser keep vertical panning while horizontal
  movement is left to the gesture.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 6.48s`).
* Layout verified in a real browser on a static reproduction of the exact bubble markup
  (`artifacts/bubble-check.html`): "No" and "Cool!" render one line tall with the clock on
  the same line, a wrapped message keeps the clock on its last line, the quote block spans
  the bubble in both colours, and the mid-swipe bubble shows the arrow behind it.
* Not verified on a device: no signed-in session in this checkout, so the drag gesture
  itself (thresholds, spring-back, arrow fade) was compiled and reasoned through, never
  swiped. The gesture is pure DOM math with no server dependency.

## Pass 13 — bigger message text, clock out of the bubble, who-reacted list

The phone screenshots showed the bubbles reading cramped and a clock on every card, and the
question was whether the time should just go. It is still there, but only where you ask for
it: holding a message shows the exact sent time, and holding a reaction chip names everyone
who picked that emoji.

### 1. Message text is a little bigger

**Cause.** The bubble was `text-[14.5px] leading-[1.45]` with inline emoji at 18 px, which
read smaller than the rest of the app and left the text tight against the edges.

**Fix.** Bubble text is `text-[15.5px] leading-[1.5]` and inline `EmojiText` art is 20 px.
The quote block follows it up (sender `text-[12px]`, preview `text-[12.5px]`), the group
sender line is `text-[12px]`, and reaction chips use 16 px art with a `text-[10.5px]` count.
Only sizes changed — colours, radii, spacing and the bubble width cap are untouched.

### 2. No clock in the bubble; the held message shows it

**Cause.** The inline `float-right` clock from Pass 12 still added visual noise to every
card and made short messages look like a log rather than a conversation.

**Fix.** The timestamp span is removed from the bubble entirely, so a message is just its
text (and its quote). The long-press tray now opens with a pill above the emoji row reading
`Today · 9:18 PM` (`chatDay · chatTime`) for the held message, which is where a "when was
this sent?" question actually gets asked. The receipt line under the newest sent message
("Sent just now" / "Seen 1 min ago") is unchanged.

### 3. Hold a reaction chip to see who reacted

**Cause.** The chip only showed `❤️ 2`; there was no way to learn who the second person
was.

**Fix.** Each emoji in the chip is now its own button with a 320 ms hold
(`startChipPress` / `cancelChipPress`, plus `contextmenu` for desktop) that opens a bottom
sheet "Reactions". It groups the message's reactions per emoji — the emoji you held first,
the rest by count — and lists every person under it with an initials avatar. Names resolve
through the shared profile cache (`loadProfiles` → `getCachedProfile`), so a group lists
real members and your own row says "You". A quick tap still does nothing, exactly like
Instagram, and the tray's reaction buttons are unchanged.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 8.66s`).
* Not verified on a device: no signed-in session, so the bigger type, the time pill and the
  who-reacted sheet were compiled, not held on a phone. The who-reacted names still depend
  on migration `20261206000000_message_reply_reactions.sql` being applied.

## Pass 14 — your own badge, the badge before a transfer, a taller hero, one clean sign-in

Reported from the phone: (1) a verified account showed no badge next to its own name on
the You page, and no badge when someone is about to send money to it; (2) the home hero
card felt short; (3) the login page looked bad and its logo was small.

### 1. The You page renders the badge again

**Cause.** Verification was never a data problem on this screen — `AuthContext` loads the
whole `profiles` row and `@shega` is in the official-handle list — but `Profile.tsx` simply
never rendered a `VerifiedBadge`. Every other surface (chat header, thread, chat details,
public profile, inbox) already did, which is why the badge existed everywhere except the
one place you look at yourself.

**Fix.** The name row is now a flex line of `full_name` + `VerifiedBadge` (16 px), using the
same rule as the rest of the app: `profile.verified_at` (or a server `is_verified`) when
present, otherwise `isVerifiedUser(profile.username)`. `Profile` gained the two optional
fields so nothing is cast. Nothing else on the page moved.

### 2. The recipient is marked verified in Send Money

**Cause.** Two gaps, not one. `SendMoneyModal` had no badge in its confirmation card, and
the `resolve_transfer_recipient()` RPC did not return a verification field at all — so even
a UI badge would have had nothing to read. That confirmation is the last screen before
money leaves the wallet, which is exactly where the badge matters.

**Fix.** The confirmation card shows the badge beside the recipient's name, reading
`is_verified` and falling back to the official handles. New migration
`20261207000000_transfer_recipient_verified.sql` replaces the lookup function so it returns
`is_verified` using the same rule as `profile_is_verified` (inlined so it does not depend on
the earlier migration being applied). Public fields only — still no email, wallet or role.

### 3. The hero is 30 px taller

`HeroBanner`'s band goes from `h-[160px]` to `h-[190px]`, still `object-cover` with the
same 20 px radius and no shadow, so the artwork crops slightly tighter instead of being
letterboxed. Measured in the browser at 390 px wide: the slide box is 335 × 190.

### 4. The sign-in screen

**Cause.** The old page stacked two 30 px `font-light` lines ("Shega Gebeya" and "Welcome
back") over a 64 px logo, then dropped floating fields straight onto the canvas. On a phone
that reads as a wall of pale, oversized type with no structure, and the fields had no
visible surface of their own.

**Fix.** Rebuilt around one raised card: a soft brand wash at the top (`radial-gradient`
from `--brand` at 16%), the logo at 104 px on a 30 px-radius surface tile with `shadow-lift`,
a 26 px semibold wordmark with "Welcome back" at 14 px muted beneath it, then a
`rounded-bento` surface card holding a full-width two-tab switch (`bg-surface2` track,
`bg-raised` active pill), the fields on `bg-surface2` with a focus ring, the primary
button, the divider and a Google button that now has its own surface. All colours come
from the existing tokens; the `Field` label is 12 px semibold.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 5.64s`).
* Sign-in rendered in the cloud browser at 390 × 844 (`login-mobile.png`): logo tile, tabs,
  fields, primary button, Google and the terms line all fit with no scroll
  (`scrollHeight === innerHeight === 844`). Home rendered at the same width (`home-hero.png`),
  hero box 335 × 190.
* Not verified: the two badges need a signed-in account, and there is still no Supabase
  project or session in this checkout, so both are compile-verified only. The transfer
  badge's server field also needs `20261207000000_transfer_recipient_verified.sql` applied;
  until then the client falls back to the official handles.

---

## Pass 15 — sign-in polish

Seven small corrections on the screen rebuilt in Pass 14. Everything else on the page is
unchanged: same logo tile, wordmark, tabs, buttons, copy and tokens.

### 1. The Google button read as disabled

**Cause.** It shared `bg-surface2` with the inputs — the same grey fill as a disabled field —
and only a `/[0.08]` hairline, so on a white card it looked like an inactive control.

**Fix.** `bg-surface` (white) with a `border-hairline/[0.14]` 1 px border, so it now reads as
a second, secondary action rather than a dead one. Measured: `rgb(255,255,255)` fill,
`1px rgba(17,17,19,0.14)` border.

### 2. Grey fields inside a white card

**Cause.** `bg-surface2` (`240 239 234`) is the inset-row token; used at full strength inside
a white card it weighted the form down.

**Fix.** The same token at 60% (`bg-surface2/60`) blends to a much lighter warm grey
(`rgba(240,239,234,0.6)`) while staying on the token, and still works in dark mode where it
lands slightly lighter than the card.

### 3. Too much air under "Welcome back"

**Cause.** The card sat at `mt-7` (28 px) below the subheading.

**Fix.** `mt-4`, so the measured gap between the subheading's baseline box and the card's top
edge is 16 px. The card now starts at y = 237.5 on a 390 × 844 viewport.

### 4. "Sign up" tab looked untappable

**Cause.** The inactive tab used `text-muted`, which at 13.5 px reads as a label rather than a
control.

**Fix.** Inactive tab is `text-fg/75` with `hover:text-fg`; the active pill still uses
`bg-raised text-fg shadow-soft`. Measured inactive colour: `rgba(17,17,19,0.75)`.

### 5. Green focus ring

**Cause.** There was a ring, but at `focus:ring-4` / `[0.12]` with a `/[0.55]` border it was
barely visible on the light fill.

**Fix.** `focus:border-accent/60` plus `focus:ring-[3px] focus:ring-accent/[0.16]`. Focused
state measured: border `rgba(20,122,68,0.6)`, shadow `0 0 0 3px rgba(20,122,68,0.16)`.

### 6. "Forgot password?" competed with the primary button

**Fix.** 12.5 px semibold → 11.5 px medium. Same `text-accent`, still a 4.5:1 contrast target.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 6.94s`).
* Sign-in rendered in the cloud browser at 390 × 844 (`artifacts/login-polish.png` and the
  focused state `artifacts/login-polish-focus.png`). Computed styles confirmed for all six
  changes; the page still fits without scrolling (`scrollHeight === innerHeight === 844`).
* Not verified on the phone itself; the changes are layout and colour only.

---

## Pass 16 — order details page

The page answered one question badly: "I paid, now what?" It had a refund button as the only
action, said "completed" twice, and left the bottom half of the phone empty.

### 1. The delivered item was not accessible

**Cause.** The buyer's actual delivery (the mail credentials the seller assigned) lives in
`digital_product_items`, surfaced by the `my_products` view — and only the Library read it.
`OrderDetails` never queried it, so after purchase the order page had nothing to tap.

**Fix.** The page now loads `my_products` for this order and groups the payloads by product.
Each purchased item gets a primary **View delivery** button that opens a sheet listing every
delivered block (`Account details` / delivered content / provider delivery data) with a
**Copy** per block and **Copy all**. Empty or `null` payloads are filtered out so no blank
rows appear. A download button is still shown when the product has a file.

### 2. "Request Refund" was the loudest thing on the page

**Cause.** A full-width `bg-danger/10` pill sat directly under the item — the biggest target
on a page whose happy path is "here is what you bought".

**Fix.** It is now a small underlined text link, **Need help?**, under the item. That opens a
sheet with **Contact support** (prefills the order ID into the Telegram message) and
**Request a refund**. The refund modal and the `refund_requests` insert are unchanged — same
fields, same behaviour, just one tap further away.

### 3. Duplicate completion

**Cause.** `StatusBadge` already rendered a green `completed` pill in the top bar, and the
banner below repeated "Order Completed / delivered successfully".

**Fix.** The `status === 'completed'` banner is gone; the pill carries it. The `paid` banners
stay, because there the pill says `ACTIVATION PENDING` / `ACTIVATING` and the banner is the
only thing that explains what that means.

### 4. The empty bottom half

**Fix.** A new **Order Information** card lists Order ID (with copy), Placed, Paid (when
present) and Payment method (the `payment_methods.name`, falling back to Transfer / Shega
Wallet). The loose "Order #…" line above the cards was removed since the card now owns it.

### 5. Total paid weight

**Fix.** `ETB` on the ink card was `font-light` at 24 px while the line-item price above was
`font-extrabold`. It is now `font-semibold`, so the two read as the same family of number.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 6.99s`).
* Rendered `/orders/:id` at 390 × 844 with stubbed REST responses (completed order, one
  credential delivery): `artifacts/order-details.png`, the delivery sheet
  `artifacts/order-delivery-sheet.png` (payload shown, copy actions present) and the help
  sheet `artifacts/order-help-sheet.png` (Contact support / Request a refund / Close).
* Page text reads: pill `completed`, items, `View delivery`, `Need help?`, Order
  Information, Total Paid — no duplicate "Order Completed" banner.
* Not verified against a real account: this checkout has no Supabase credentials, so the
  payloads were stubbed. The query is the same `my_products` view the Library already uses.

---

## Pass 17 — short order IDs

The order page showed a raw 36-character UUID as the Order ID, so the row had to truncate
(`4882a34d-7240-482a-9dff-6e080aa…`) and the copy button copied something nobody would read
out loud. That UUID is the database key; it was never meant to be the customer-facing number.

### Fix

* A new `orderCode(id)` helper in `src/lib/utils.ts` derives a stable, readable code from the
  order's UUID — `SG-9M1E-NV7J`. Same order, same code on every device. It needs no new
  column, no migration and no backfill, so **existing orders get a short ID immediately**.
  The alphabet is Crockford base32 (no I/L/O/U), so `0/O` and `1/I` cannot be confused when a
  customer reads it over the phone.
* The Order Information row now shows the code and its copy button copies the code. The
  support message prefill (`Contact support`) uses the code too, and the same code appears in
  the Orders list, the payment page, My Products support messages and the admin order lists.
* Admin → Lookup now accepts `SG-XXXX-XXXX` (dashes and spaces optional) by matching the code
  against the 500 most recent orders, in addition to email / UUID / product ID. That keeps
  "customer sends the number, support pastes it" working.

Internal identifiers (`/orders/:uuid` routes, `order_id` foreign keys, delivery RPCs, refunds)
are untouched — only what a human reads changed. No escrow, refund or dispute logic was
touched.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 8.12s`).
* Rendered `/orders/4882a34d-7240-482a-9dff-6e080aab1234` at 390 × 844 with stubbed REST
  responses: Order ID reads **SG-9M1E-NV7J** on one line with the copy button beside it; the
  page does not scroll horizontally (`scrollWidth` 375 ≤ 390) — `artifacts/order-code-id.png`.
* Not verified on a real account: this checkout has no Supabase credentials, so the order was
  stubbed. The code is a pure function of the same `orders.id` the live page already loads.

---

## Pass 18 — support lives in the app, not in Telegram

"Contact support" copied a block of text to the clipboard and then opened
`https://t.me/Shegagebeyasupport` in a new tab. That ended the app: the customer lost the
thread, the order they were looking at and often the copied text too (a browser that opens a
new app can drop the clipboard), and anyone without Telegram had no support at all.

### Fix

* `src/lib/support.ts` resolves the official **@shega** account (`search_users`, with the Send
  Money resolver as a fallback), opens (or reuses) the 1:1 conversation with
  `start_direct_conversation`, and navigates to `/chat/:id` with the message already in the
  composer. No clipboard, no new tab, no Telegram.
* The draft is one line — the composer is a single-line input — and carries the short order
  code and the product: `Hi Shega support — Order SG-9M1E-NV7J · Canva Pro — 1 year. Issue: `.
  The customer types the issue and taps Send; the composer, receipts, reactions and replies
  are the normal chat, unchanged.
* Both entry points use it: the order page's "Need help?" → "Contact support", and the
  Support button on each Library row.
* The draft travels in history state and is removed from the entry once typed in, so a reload
  starts with an empty composer instead of a stale half-written request.
* **Caret bug caught while testing:** the pre-filled line puts the prompt at the end, but a
  tap in the middle of the field placed the caret there, so the issue was typed *into* the
  sentence ("Hi Shega support my file did not download— Order …"). While the text is still
  exactly the draft, tapping or focusing the field now moves the caret to the end; the moment
  the customer edits it, normal caret behaviour returns.
* Terms of Service §6 and the Privacy Policy contact line no longer point at a Telegram
  support channel.

Escrow release, refunds and disputes are untouched: the refund modal and `refund_requests`
insert are byte-for-byte what they were, and only the support destination changed.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 6.71s`).
* Order page at 390 × 844 with stubbed REST: "Need help?" → "Contact support" navigates to
  `/chat/<conversation>` and the composer holds
  `Hi Shega support — Order SG-9M1E-NV7J. Issue: ` — `artifacts/support-chat-prefill.png`.
* Library row → Support: composer holds
  `Hi Shega support — Order SG-9M1E-NV7J · Canva Pro — 1 year. Issue: `.
* Tapped the middle of the field, typed "my file did not download", tapped Send: the RPC
  payload was `"Hi Shega support — Order SG-9M1E-NV7J. Issue: my file did not download"` and
  the composer cleared — `artifacts/support-chat-sent.png`.
* Not verified on a real account: this checkout has no Supabase credentials, so the RPCs and
  the order were stubbed. **The live database must have an account whose username is
  `shega`** — that handle is what the support button resolves.

---

## Pass 19 — Support looked up the customer's own account (`Pick another person`)

### Symptom

Tapping "Contact support" on an order went quiet for about a second and then showed the
toast **"Pick another person"**.

### Root cause

That sentence is SQL, not a product message: `start_direct_conversation` returns it when
`p_user is null or p_user = auth.uid()`. The support lookup only knew one handle (`shega`)
and never excluded the person signed in, so when the signed-in profile is the official
account (the owner's phone, where @shega is the account in use) the lookup resolved to
*you*, the chat RPC refused a chat with yourself, and `support.ts` passed the function's
raw `error` string straight to the toast.

### Fix

* `src/lib/support.ts` now tries both official handles (`shega`, then `robel` — the two
  verified handles from the profile migrations) and **skips any hit that is the caller**
  (`is_self` from `resolve_transfer_recipient`, or an id equal to the signed-in user).
  `search_users` never returns the caller, so its hits stay usable.
* A profile named `Shega Gebeya` is accepted when the storefront account has no username
  set yet — the reason the single-handle lookup could find nothing at all.
* SQL wording never reaches a buyer any more: a rejected/absent chat RPC becomes
  "Could not open the support chat. Please try again." (the SQL text goes to `console.warn`),
  no match becomes "Support chat isn't available right now…", and the self case says so
  plainly: "You are signed in as the Shega support account, so there is no support chat to
  open."
* The one-second silence is gone: the "Contact support" row shows "Opening the chat…" with
  a spinner and stays disabled until the conversation opens (or the toast explains why), and
  the Library's Support link shows "Opening…".

Escrow release, refunds and disputes are untouched.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 7.08s`).
* 390 × 844 with stubbed REST/auth, three scenarios:
  * support account is someone else → navigates to `/chat/c0000000-…` (prefill unchanged);
  * `resolve_transfer_recipient` returns `is_self` (the reported failure) → stays on the
    order page and shows "You are signed in as the Shega support account, so there is no
    support chat to open.";
  * `start_direct_conversation` returns `{ error: 'Pick another person' }` → shows
    "Could not open the support chat. Please try again." — `artifacts/support-error-toast.png`.
* Not verified against the live database (no credentials here). The account that reported
  this is the official one, so support from *that* account cannot open a chat with itself by
  design — it needs a customer account to prove the happy path end to end.

---

## Pass 20 — The message box shows what you wrote, and Enter makes a line

*Reported from a phone, next to a Telegram screenshot of the same support draft:*

> the difference is clear, the telegram one expandes and the shega only one line. users
> doesn't even know what it says. and look at the 'enter' key on my keyboard, the telegram
> one isn't 'send' that's what i want, i want a new line instead of sending

### Root cause

The composer was a single-line `<input type="text">` with `enterKeyHint="send"` and an
`onKeyDown` that called `preventDefault()` on Enter. The support draft is three lines
("Hi Shega support / Order SG-… / Issue:"), so the browser scrolled the one visible line
sideways and the last two lines were invisible — the buyer saw a clipped fragment of the
greeting and nothing else. On the phone keyboard, `enterKeyHint="send"` put a send glyph on
the return key, which is the opposite of a chat where Enter starts a new line.

### Fix

* `src/pages/ChatRoom.tsx`: the composer is now a `<textarea rows={1}>` that grows with the
  text (`scrollHeight`, one line → five) and then scrolls, so a multi-line draft or a long
  message is shown in full instead of one clipped line. The emoji button sits on the bottom
  line as the box grows; the attach and send buttons already sat on the bottom.
* Enter writes a newline again; `enterKeyHint="enter"` puts the return glyph back on the
  phone keyboard. Sending is the round button, and Ctrl/Cmd+Enter still sends immediately
  for anyone on a physical keyboard.
* The tap-anywhere-to-dismiss-keyboard check and the support draft's caret-at-end behaviour
  were moved to the textarea; nothing else about the composer changed.

Escrow release, refunds and disputes are untouched.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 10.77s`).
* 390 × 844 with stubbed REST/auth: filled the three-line support draft →
  `textarea` height 88 px (three lines, no clipping), `enterkeyhint="enter"`; pressing Enter
  appended `\n` and did **not** send; typing continued after it.
  Screenshot: `artifacts/chat-composer-multiline.png`.
* Not checked on a real phone keyboard (no device here); the phone screenshots are the
  report, and the rendered textarea on a 390 px viewport is above.

---

## Pass 21 — Support can tap an order code in a chat

*Asked from the official account:*

> make the order id click to copy and automatically redirect to lookup on the admin panel and
> show details of that product. BUT only when user @shega taps it.

### What changed

* `src/pages/ChatRoom.tsx`: message bodies are rendered by a small `MessageText` splitter. For the
  **official account only** (`profile.username` matching the support handles `shega` / `robel`),
  every `SG-XXXX-XXXX` in a message is a chip. Tapping it copies the code (toast: "Order SG-… copied")
  and opens `/admin/lookup?q=SG-…`. For every other account the code is ordinary text — no chip,
  no tap target, no copy.
* `src/pages/admin/AdminLookup.tsx`: reads `?q=` and runs the search as soon as the page opens, so the
  tapped order is already on screen. Order results now also fetch the products behind the line items
  and show each product's price, stock and active state under the item.
* `src/pages/admin/AdminLayout.tsx` / `AdminLock.tsx`: the admin lock remembers the page that sent
  you there, so unlocking returns to `/admin/lookup?q=…` instead of the dashboard. This was the gap
  that made the redirect land on the wrong page after the PIN.

The composer is unchanged from Pass 20 — it stays the simple growing box that takes Enter as a new
line, as in the Telegram screenshot.

Escrow release, refunds and disputes are untouched.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 7.80s`).
* 390 × 844 with stubbed REST/auth, signed in as `@shega` (admin):
  * the buyer's message shows an `SG-9M1E-NV7J` chip (`artifacts/order-chip-support.png`);
  * tapping it goes to the admin lock, and after the PIN it opens
    `/admin/lookup?q=SG-9M1E-NV7J` with the order, its status/total and the product line
    ("Product ETB 500.00 · stock 10 · active") on screen (`artifacts/admin-lookup-from-chat.png`).
* Signed in as an ordinary buyer (`@buyer`): the same message shows the code as plain text, chip
  count 0 (`artifacts/order-code-plain-buyer.png`).
* Not checked against the live database or a real device.

---

## Pass 22 — The composer, exactly like the phone screenshot

*Asked with a screenshot of the draft in the message box:*

> i want it to be like this exactly

### What changed

* `src/lib/support.ts` — `supportDraft()` is now one detail per line, the way it was typed:
  ```
  Hi Shega support 👋
  Order: SG-FY9Z-BT27
  Issue: |
  ```
  The caret is pinned after `Issue: `, so the person only types the problem. A product (My Products →
  Support) adds one more line, `Item: <product>`, between the order and the issue; nothing else in the
  draft changed.
* `src/pages/ChatRoom.tsx` — the box now reads like the screenshot: white field with a 1 px pale
  green border (`ring-accent/25`, 20 px radius) instead of the grey fill, the emoji button inside the
  field on its last line, the `+` on the left, and the round brand-green send button with the paper
  plane on the right. Multi-line still: Enter writes a new line, the box grows to five lines, the round
  button sends.
* `src/pages/ChatRoom.tsx` — the order-code chip keeps its colour on a green "mine" bubble (the
  official account's own messages): white text on a white-tint chip. It was brand-green on brand-green
  and unreadable there. The grey bubble keeps the green chip.
* `bg-accent/12` (the chip's old fill) is not in Tailwind's opacity scale, so it compiled to nothing;
  the chip uses `/15`, which is generated.

Escrow release, refunds and disputes are untouched.

### Checks run

* `tsc --noEmit` → exit 0; `vite build` → exit 0 (`✓ built in 9.91s`).
* 390 × 844 with stubbed REST/auth, signed in as the official account: the box is 88 px tall for the
  three-line draft, `border-radius: 20px`, white background, `2px rgba(20,122,68,.5)` focus ring, send
  button `44 × 44`, `rgb(20,122,68)`, fully round (`artifacts/chat-composer-telegram.png`). The chip in
  the buyer's grey bubble renders `rgb(20,122,68)` text on `rgba(20,122,68,.15)`; inside the official's
  own green bubble it renders white on `rgba(255,255,255,.15)`.
* Not checked on a real phone or against the live database.
