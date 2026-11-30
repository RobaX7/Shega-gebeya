import { useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Horizontal carousel. Phone: swipe, identical to before.
 * Desktop (lg+): arrow buttons (arrows=true) or click-and-drag + thin scrollbar (arrows=false).
 */
export default function HScroll({ children, arrows = true }: { children: ReactNode; arrows?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ down: false, x: 0, left: 0, moved: false });

  const by = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  const dragProps = arrows
    ? {}
    : {
        onMouseDown: (e: React.MouseEvent) => {
          const el = ref.current;
          if (!el) return;
          drag.current = { down: true, x: e.pageX, left: el.scrollLeft, moved: false };
        },
        onMouseMove: (e: React.MouseEvent) => {
          const el = ref.current;
          if (!el || !drag.current.down) return;
          const dx = e.pageX - drag.current.x;
          if (Math.abs(dx) > 5) drag.current.moved = true;
          el.scrollLeft = drag.current.left - dx;
        },
        onMouseUp: () => { drag.current.down = false; },
        onMouseLeave: () => { drag.current.down = false; },
        onDragStart: (e: React.DragEvent) => e.preventDefault(),
        onClickCapture: (e: React.MouseEvent) => {
          if (drag.current.moved) {
            e.preventDefault();
            e.stopPropagation();
            drag.current.moved = false;
          }
        }
      };

  return (
    <div className="relative">
      <div
        ref={ref}
        {...dragProps}
        className={`-mx-4 px-4 overflow-x-auto lg:mx-0 lg:px-0 lg:py-1 ${
          arrows ? 'no-scrollbar' : 'no-scrollbar lg:[scrollbar-width:thin] lg:[-ms-overflow-style:auto] lg:pt-3 lg:pb-3 lg:cursor-grab'
        }`}
      >
        <div className="flex gap-3 lg:gap-4">{children}</div>
      </div>
      {arrows && (
        <>
          <button
            type="button"
            onClick={() => by(-1)}
            aria-label="Scroll left"
            className="hidden lg:flex absolute left-0 top-1/3 -translate-x-1/2 w-10 h-10 rounded-full bg-surface text-fg shadow-float border border-hairline/[0.07] items-center justify-center hover:bg-surface2 transition z-10"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => by(1)}
            aria-label="Scroll right"
            className="hidden lg:flex absolute right-0 top-1/3 translate-x-1/2 w-10 h-10 rounded-full bg-surface text-fg shadow-float border border-hairline/[0.07] items-center justify-center hover:bg-surface2 transition z-10"
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}
