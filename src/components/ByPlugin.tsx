import { Quote } from "lucide-react";
import { cx } from "../lib/cx";

/**
 * Text a plugin wrote, set apart so it is never mistaken for Sentinel's own words. `inline`
 * is for places that only take running text, such as a heading.
 */
export function ByPlugin({ children, inline = false }: { children: string; inline?: boolean }) {
  const Tag = inline ? "span" : "blockquote";
  return (
    <Tag
      data-by-plugin
      className={cx(
        "rounded-r-control border-l-4 border-dotted border-neutral bg-surface-2 text-ink-2 italic wrap-anywhere",
        inline ? "inline-block px-2 py-0.5" : "block px-3 py-1.5",
      )}
    >
      <Quote className="mr-2 inline size-3 text-ink-3" aria-hidden />
      {children}
      <span className="ml-2 text-xs font-normal tracking-normal text-ink-3 not-italic">(written by the plugin)</span>
    </Tag>
  );
}
