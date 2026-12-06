import { useMemo, useState } from 'react';

/**
 * A bio that cannot take over the page. The first `limit` words are shown and
 * anything longer sits behind a Read more / Show less toggle — so a 5,000 word
 * bio renders as a few tidy lines instead of a wall of text.
 */
export default function ExpandableBio({
  text,
  limit = 28,
  className = '',
  buttonClassName = '',
}: {
  text: string | null | undefined;
  /** Words shown before the toggle appears. */
  limit?: number;
  className?: string;
  buttonClassName?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  const clean = (text ?? '').trim();
  const { preview, long } = useMemo(() => {
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length <= limit) return { preview: clean, long: false };
    return { preview: `${words.slice(0, limit).join(' ')}…`, long: true };
  }, [clean, limit]);

  if (!clean) return null;

  return (
    <div className={className}>
      <p className="whitespace-pre-wrap break-words">{expanded ? clean : preview}</p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={`press mt-1 inline-flex items-center text-[12px] font-bold text-accent ${buttonClassName}`}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}
