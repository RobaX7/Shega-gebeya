import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one emoji renderer.
 *
 * Android draws its own emoji, which is what made the chat look like a
 * different app next to Instagram and TikTok. These 24 emoji are drawn from
 * Microsoft's Fluent 3D set (MIT), shipped from `public/emoji` so they render
 * identically on every Android, iPhone and desktop — and so they can be
 * animated with CSS rather than a static system glyph.
 *
 * Anything outside the set still falls back to the platform glyph, and a
 * failed image request falls back too, so a missing file can never leave a
 * blank bubble.
 */
const SLUGS: Record<string, string> = {
  '👍': 'thumbs_up',
  '❤': 'heart',
  '😂': 'joy',
  '🙏': 'pray',
  '🔥': 'fire',
  '😍': 'heart_eyes',
  '😊': 'blush',
  '👌': 'ok_hand',
  '🙌': 'raised_hands',
  '💯': 'hundred',
  '✅': 'check',
  '🎉': 'party',
  '💰': 'money_bag',
  '🛒': 'cart',
  '📦': 'package',
  '🚚': 'truck',
  '😅': 'sweat',
  '😮': 'wow',
  '😢': 'cry',
  '🤝': 'handshake',
  '👋': 'wave',
  '⭐': 'star',
  '⚡': 'bolt',
  '💬': 'speech',
};

/** The quick reaction row shown on long-press, in Instagram's order. */
export const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '🔥'];

/** Every emoji that has artwork — also the composer picker's list. */
export const EMOJI_SET = Object.keys(SLUGS).map((c) => (c === '❤' ? '❤️' : c));

const BASE = `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/emoji`;

const key = (char: string) => char.replace(/[\uFE0F\u200D]/g, '');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches any emoji we have artwork for, with or without the VS16 selector. */
const ART_RE = new RegExp(`(${Object.keys(SLUGS).map((c) => `${escapeRe(c)}\\uFE0F?`).join('|')})`, 'g');

export default function Emoji({
  char,
  size = 20,
  className,
}: {
  char: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const slug = SLUGS[key(char)];

  if (!slug || failed) {
    return (
      <span
        role="img"
        aria-label={char}
        className={cn('inline-block leading-none', className)}
        style={{ fontSize: size, lineHeight: 1 }}
      >
        {char}
      </span>
    );
  }

  return (
    <img
      src={`${BASE}/${slug}.png`}
      alt={char}
      width={size}
      height={size}
      draggable={false}
      decoding="async"
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn('inline-block select-none align-[-0.15em]', className)}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * Message text with the same artwork inline, so a ❤️ sent in a sentence looks
 * like the ❤️ a double-tap adds. Unknown emoji and all other characters are
 * left exactly as they were.
 */
export function EmojiText({ text, size = 18 }: { text: string; size?: number }) {
  if (!text) return null;
  if (!ART_RE.test(text)) {
    ART_RE.lastIndex = 0;
    return <>{text}</>;
  }
  ART_RE.lastIndex = 0;

  const parts = text.split(ART_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <Emoji key={`${part}-${i}`} char={part} size={size} />
        ) : part ? (
          <span key={`t-${i}`}>{part}</span>
        ) : null
      )}
    </>
  );
}
