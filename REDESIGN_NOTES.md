# Gebeya UI redesign — notes

Backup taken before any change: `backup/src-pre-redesign-20261129-2021.tar.gz` (src, tailwind config, index.html, package.json) and git tag `pre-ui-redesign`.

Business logic, API calls, routes, queries and data shapes were not changed. Everything below is the visual layer, layout, motion and shared primitives.

---

## Design tokens

One source of truth: `src/index.css` (`:root` + `[data-theme='dark']`) exposed through `tailwind.config.js`. Components only use these names.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `canvas` | `#F6F5F2` (warm off-white) | `#0B0B0C` | page background |
| `surface` | `#FFFFFF` | `#141416` | cards, sheets, nav |
| `surface2` | `#F0EFEA` | `#1C1C1F` | inset rows, chips, tracks |
| `surface3` | `#E7E6E0` | `#26262A` | pressed tracks, skeletons |
| `fg` | `#111113` | `#F5F5F7` | primary ink |
| `muted` | `#6B6B72` | `#A0A0A8` | secondary text |
| `faint` | `#9A9AA1` | `#6E6E76` | tertiary text / icons |
| `hairline` | ink @ 6–10% | white @ 6–10% | 1px separators only |
| `accent` (`brand`) | `#147A44` | `#3EBE7A` | the one brand colour |
| `onbrand` | white | near-black | text on a brand fill |
| `ok` / `warn` / `danger` | soft green / amber / red | lighter variants | small status text only |

Shape: radius `tile` 20, `bento` 28, `hero` 34, plus `rounded-full` pills. Shadows: `soft`, `lift`, `float` (large blur, low alpha). Motion: `ease-spring` / `ease-ios`, press = `scale(0.97)`, durations 180–300 ms, all `prefers-reduced-motion` guarded.

Brand colour was kept (Gebeya green) and only desaturated slightly; it is used for the primary action, active states and small highlights, never as a large background.

Type: system UI (`SF Pro` on iOS, `Inter`/`Roboto` elsewhere) with `Noto Sans Ethiopic` in the fallback stack so Amharic renders correctly on both platforms; no webfont download, so no FOUT/offline hole. Big screen titles are 26–30px light with a two-tone pair (dark line + faint line), section titles 20px/600, body 14–15px, meta 11–12px, numbers use `.tnum`.

## Components added (`src/components/ui/`)

`Screen` (+ `PageTitle`, `SectionHead`, `TopBar`, `useScrolled`), `Button`, `GlassButton`, `Card`, `InfoTile`, `Price` + `QtyStepper`, `Segmented` (pill tabs), `Sheet` (bottom sheet with drag handle, scroll lock, Escape), `Skeleton` / `SkeletonCard` / `SkeletonRow`, `EmptyState` (empty / error / offline), plus `OfflineBanner` and `lib/theme.ts` (light / dark / system, persisted, applied before first paint from `index.html`, mirrored to the Capacitor status bar).

## Per screen

- **Home** — personalised greeting (time of day + first name), big rounded search field with camera/voice affordances, category chip rail, compact deal card (replaces the large 3D hero card), bento trust tiles, category strip, "New arrivals" carousel, the existing category collections (grid + carousel, unchanged grouping logic), seller marketplace divider and a calmer "start selling" card. A compact search fades in beneath the header only after 140px of scroll (transform/opacity only, so scrolling never reflows the page — this is the minimising search behaviour). The previous Three.js hero, marquee and scroll-reveal copy still exist as files (`components/home/*`), but Home no longer mounts the WebGL scene; three.js therefore left the bundle.
- **Product detail** — tinted gradient pulled from the product photo via canvas (falls back to the brand tint), floating glass back / save / share, image rail with "+N" and photo dots, two-tone title with brand/type line, seller + rating row, stock line, three info tiles, delivery row with "Update", price card with superscript cents and quantity stepper, SMM target-link field, sticky segmented tabs (Overview / Specs / Reviews), reviews list, message-seller, and a floating blurred buy bar above the home indicator. Desktop keeps an inline buy button and a wider layout.
- **Search** — frosted search chrome, category shortcut chips, sort sheet (newest / price / discount), grid ↔ list toggle, skeleton, no-results and error states, seller-listing separators.
- **Browse (Categories)** — round category shortcuts on the canvas with names underneath; skeleton and error/empty states.
- **Orders** — two-tone title, pill filters with counts, compact order rows (thumb, price, status chip, date); skeleton and empty states.
- **Order details** — glass top bar, tokenised cards for items, delivery details, payment reference and total, refund sheet still intact.
- **Profile** — identity card with avatar upload and username sheet, wallet card with hide/show, stat tiles, appearance control (Light / Dark / System), grouped menu, account details, admin and logout rows.
- **Login / sign-up** — single clean auth screen (two-tone heading, pill mode switch, tokenised fields, Google button, terms). The old desktop artboard with the oversized green panel and blurred blobs is gone.
- **Checkout** — step row, summary card, delivery fields, payment method as selectable cards, totals card, floating pay bar; all order/validation/rpc code untouched.
- **Notifications / Favourites** — one rounded grouped list, unread dot, dismiss, glass top bar; empty states.
- **Wallet, PayOrder, About, BecomeSeller, MyProducts, SecureReader, legal, Deals, Chat, Seller dashboard** — reskinned at token level (surfaces, text, brand fill, radii) so they belong to the same system; their layouts were not reworked.
- **Admin** (`/admin/*`) — deliberately untouched, still light-only.

## Decisions made without asking

- Kept the existing green brand colour instead of introducing a new accent.
- Dropped the 3D hero from Home after your feedback on the big card's size, colour and background; the files remain if you want them back.
- Dark mode is implemented as tokens, not `dark:` variants, so a single class set works in both themes.
- No new dependencies were added. `@capacitor/haptics` is not installed, so favourite/buy feedback uses a small CSS pop instead of haptics.
- Glass surfaces have solid fallbacks for webviews without `backdrop-filter`.

## What to test on a device

1. Scroll Home: the compact search should fade in smoothly with no jump; the pill nav should sit above the home indicator.
2. Product detail: photo tint, thumbnail rail, quantity stepper, buy bar above the keyboard when the SMM link field is focused, tabs.
3. Buy flow end to end (wallet and Telebirr/CBE) — unchanged logic, but the screens were restyled.
4. Toggle Profile → Appearance and confirm the status bar icons flip on device.
5. Long lists (500 products on Home) and images on a slow connection: skeletons should hold layout, no shift.
6. Admin pages in dark mode will still be light — expected.
