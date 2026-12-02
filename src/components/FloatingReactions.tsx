import type { CSSProperties } from 'react';

export interface FloatingEmojiItem {
  id: string;
  emoji: string;
  leftPercent: number;
  swayA: number;
  swayB: number;
  swayC: number;
  swayD: number;
  sizePx: number;
}

interface FloatingReactionsProps {
  items: FloatingEmojiItem[];
}

export default function FloatingReactions({ items }: FloatingReactionsProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-30"
      aria-hidden="true"
    >
      {items.map((item) => {
        const style = {
          left: `${item.leftPercent}%`,
          fontSize: `${item.sizePx}px`,
          '--sway-a': `${item.swayA}px`,
          '--sway-b': `${item.swayB}px`,
          '--sway-c': `${item.swayC}px`,
          '--sway-d': `${item.swayD}px`,
        } as CSSProperties;

        return (
          <span
            key={item.id}
            style={style}
            className="animate-float-emoji absolute bottom-4 select-none drop-shadow-lg"
          >
            {item.emoji}
          </span>
        );
      })}
    </div>
  );
}
