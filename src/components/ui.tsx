// The shared building blocks. Pages use these rather than repeating class strings, so a
// change of look happens here and in index.css. Colours are tokens (see index.css).
import { AlertTriangle, CircleAlert, Info, Loader2, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "../lib/cx";
import type { Tone } from "../lib/tone";

export type { Tone };

// ---- Text ---------------------------------------------------------------------------

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex items-end gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="mt-1 text-sm text-ink-2">{subtitle}</p>
      </div>
      {actions}
    </header>
  );
}

/** Secondary explanation. `fine` is for footnotes about what the figures do and do not cover. */
export function Note({ children, fine = false, className }: { children: ReactNode; fine?: boolean; className?: string }) {
  return <p className={cx(fine ? "text-xs leading-relaxed text-ink-3" : "text-sm text-ink-2", className)}>{children}</p>;
}

/** A small heading inside a panel. */
export function Subheading({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h3 className={cx("mb-1.5 text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase", className)}>{children}</h3>
  );
}

/** A file system path: one line, monospaced, with the whole path on hover. */
export function PathText({ path, className }: { path: string; className?: string }) {
  return (
    <span className={cx("truncate font-mono text-xs", className)} title={path}>
      {path}
    </span>
  );
}

// ---- Surfaces -----------------------------------------------------------------------

/** The frosted surface everything sits on. */
export function Card({
  as: Tag = "div",
  className,
  children,
}: {
  as?: "div" | "article" | "section";
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cx("rounded-panel border border-line bg-surface shadow-panel", className)}>{children}</Tag>;
}

/** A titled section. */
export function Panel({
  title,
  icon: Icon,
  description,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  icon?: LucideIcon;
  /** One or two sentences under the title. */
  description?: ReactNode;
  /** Buttons or badges at the top right. */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card as="section" className={cx("p-5", className)}>
      <div className="mb-3 flex items-start gap-3">
        {Icon && <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold tracking-[-0.005em]">{title}</h2>
          {description && <p className="mt-1 text-sm text-ink-2">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </Card>
  );
}

/** Rows separated by hairlines. */
export function Rows({
  children,
  ordered = false,
  focusable = false,
  className,
}: {
  children: ReactNode;
  ordered?: boolean;
  /** For a list that scrolls on its own, so the keyboard can reach and scroll it. */
  focusable?: boolean;
  className?: string;
}) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag tabIndex={focusable ? 0 : undefined} className={cx("divide-y divide-line", className)}>
      {children}
    </Tag>
  );
}

/** Classes for a whole row that is itself a button. */
export const rowButton =
  "w-full cursor-pointer rounded-control text-left transition-colors duration-150 hover:bg-surface-2";

// ---- Buttons ------------------------------------------------------------------------

export type ButtonVariant = "primary" | "secondary" | "ghost" | "warn" | "danger" | "link";

const BUTTON: Record<ButtonVariant, string> = {
  primary: "bg-accent-fill text-on-accent shadow-glow hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface-2 text-ink hover:border-control",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  /** For the actions that move files. */
  warn: "bg-warn-fill text-on-warn hover:bg-warn-hover",
  /** The second, confirming click of a removal. */
  danger: "border border-danger/50 bg-danger-soft text-danger hover:border-danger",
  link: "text-accent underline-offset-4 hover:underline",
};

const SIZE = { sm: "h-7 gap-1.5 px-2.5 text-xs", md: "h-9 gap-2 px-3.5 text-sm" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: LucideIcon;
  /** Shows a spinner in place of the icon. It does not disable the button by itself. */
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  busy = false,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const link = variant === "link";
  return (
    <button
      type={type}
      className={cx(
        "inline-flex cursor-pointer items-center justify-center rounded-control font-medium whitespace-nowrap",
        "transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150",
        "disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none",
        link ? "min-w-0 gap-1 text-sm" : cx(SIZE[size], "shrink-0 enabled:active:scale-[0.97]"),
        BUTTON[variant],
        className,
      )}
      {...props}
    >
      {busy ? <Spinner className="size-4" /> : Icon && <Icon className="size-4 shrink-0" aria-hidden />}
      {children}
    </button>
  );
}

/** A button that is only an icon; `label` is its accessible name and tooltip. */
export function IconButton({
  label,
  icon,
  busy,
  className,
  ...props
}: Omit<ButtonProps, "children" | "variant" | "size" | "icon"> & { label: string; icon: LucideIcon }) {
  return (
    <Button
      variant="ghost"
      aria-label={label}
      title={label}
      icon={icon}
      busy={busy}
      className={cx("w-9 !px-0", className)}
      {...props}
    />
  );
}

// ---- Form controls ------------------------------------------------------------------

const CONTROL =
  "h-9 rounded-control border border-control bg-surface-2 px-2.5 text-sm text-ink transition-colors " +
  "placeholder:text-ink-3 hover:border-accent disabled:cursor-not-allowed disabled:opacity-45";

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(CONTROL, "cursor-pointer pr-1", className)} {...props} />;
}

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(CONTROL, className)} {...props} />;
}

export function Checkbox({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2">
      <input
        type="checkbox"
        className="size-4 cursor-pointer accent-(--s-accent-fill)"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** An on/off setting with its explanation. A checkbox underneath. */
export function Switch({
  label,
  detail,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  detail: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className={cx("flex items-start gap-4 text-sm", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="mt-0.5 block text-ink-2">{detail}</span>
      </span>
      <span className={cx("relative mt-0.5 inline-flex shrink-0", disabled && "opacity-45")}>
        <input
          type="checkbox"
          className={cx(
            "peer h-6 w-11 appearance-none rounded-full border border-control bg-surface-2 transition-colors",
            "checked:border-accent-fill checked:bg-accent-fill",
            disabled ? "cursor-not-allowed" : "cursor-pointer",
          )}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span
          className="pointer-events-none absolute top-1 left-1 size-4 rounded-full bg-neutral transition-[translate,background-color] duration-200 ease-soft peer-checked:translate-x-5 peer-checked:bg-on-accent"
          aria-hidden
        />
      </span>
    </label>
  );
}

// ---- Tabs ---------------------------------------------------------------------------

/** A row of tabs with arrow-key movement. The caller renders what the chosen tab shows. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  function onKeyDown(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === value);
    const n = tabs.length;
    const next =
      e.key === "ArrowRight"
        ? (i + 1) % n
        : e.key === "ArrowLeft"
          ? (i - 1 + n) % n
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? n - 1
              : null;
    const tab = next === null ? undefined : tabs[next];
    if (next === null || !tab) return;
    e.preventDefault();
    onChange(tab.id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex flex-wrap gap-1 rounded-control border border-line bg-surface-2 p-1"
    >
      {tabs.map((t) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cx(
              "cursor-pointer rounded-[0.45rem] px-3 py-1 text-sm transition-colors duration-150",
              selected ? "bg-accent-soft font-medium text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

// ---- Status ---------------------------------------------------------------------------

const BADGE: Record<Tone, string> = {
  neutral: "border-line bg-surface-2 text-ink-2",
  accent: "border-transparent bg-accent-soft text-accent",
  warn: "border-transparent bg-warn-soft text-warn",
  danger: "border-transparent bg-danger-soft text-danger",
};

export function Badge({
  tone = "neutral",
  icon: Icon,
  title,
  children,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        BADGE[tone],
      )}
    >
      {Icon && <Icon className="size-3" aria-hidden />}
      {children}
    </span>
  );
}

const CALLOUT: Record<Tone, { box: string; mark: string; icon: LucideIcon }> = {
  neutral: { box: "border-line bg-surface-2", mark: "text-ink-3", icon: Info },
  accent: { box: "border-line bg-accent-soft", mark: "text-accent", icon: Info },
  warn: { box: "border-warn/35 bg-warn-soft", mark: "text-warn", icon: AlertTriangle },
  danger: { box: "border-danger/35 bg-danger-soft", mark: "text-danger", icon: CircleAlert },
};

/** A boxed remark that must not be missed. Pass `role` when it is a note or an alert. */
export function Callout({
  tone = "neutral",
  role,
  icon,
  className,
  children,
}: {
  tone?: Tone;
  role?: "note" | "alert" | "status";
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  const look = CALLOUT[tone];
  const Icon = icon ?? look.icon;
  return (
    <div role={role} className={cx("flex items-start gap-3 rounded-control border p-3 text-sm", look.box, className)}>
      <Icon className={cx("mt-0.5 size-4 shrink-0", look.mark)} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** A one-line caution in running text. */
export function Warning({
  children,
  role,
  className,
}: {
  children: ReactNode;
  role?: "alert";
  className?: string;
}) {
  return (
    <p role={role} className={cx("flex items-start gap-2 text-sm text-warn", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
    </p>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <Callout tone="danger" role="alert" className="animate-fade text-danger">
      {message}
    </Callout>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("shrink-0 animate-spin", className ?? "size-4")} aria-hidden />;
}

/** Waiting for the backend. The bars only suggest where content will appear. */
export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="animate-fade space-y-2.5 py-1">
      <p className="flex items-center gap-2 text-sm text-ink-3">
        <Spinner className="size-4 text-accent" />
        {label}
      </p>
      <div className="space-y-1.5" aria-hidden>
        <div className="h-2 w-3/5 animate-shimmer rounded-full bg-track" />
        <div className="h-2 w-2/5 animate-shimmer rounded-full bg-track" />
      </div>
    </div>
  );
}

/** Nothing to show, and why. */
export function EmptyState({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon?: LucideIcon;
  title?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-control border border-dashed border-line-strong p-4 text-sm">
      {Icon && <Icon className="size-5 text-ink-3" aria-hidden />}
      {title && <p className="font-medium">{title}</p>}
      {children && <div className="text-ink-2">{children}</div>}
      {action}
    </div>
  );
}

// ---- Figures --------------------------------------------------------------------------

/** A share of a whole as a bar. Without `label` it is decoration beside a printed figure. */
export function Meter({
  percent,
  tone = "accent",
  label,
  valueText,
  className,
}: {
  percent: number;
  tone?: "accent" | "warn" | "neutral";
  label?: string;
  valueText?: string;
  className?: string;
}) {
  const fill = tone === "warn" ? "bg-warn" : tone === "neutral" ? "bg-neutral" : "bg-accent";
  const semantics = label
    ? {
        role: "meter",
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(percent),
        "aria-valuetext": valueText,
      }
    : { "aria-hidden": true };
  return (
    <span {...semantics} className={cx("block h-2 w-full overflow-hidden rounded-full bg-track", className)}>
      <span
        className={cx("block h-full origin-left animate-grow rounded-full transition-[width] duration-500", fill)}
        style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }}
      />
    </span>
  );
}

/** A labelled figure. */
export function Stat({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">
        {value}
        {detail && <span className="font-normal text-ink-2"> {detail}</span>}
      </dd>
    </div>
  );
}

/** Term and description pairs in two columns. Children are `<Fact>`s. */
export function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cx("grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1.5 text-sm", className)}>{children}</dl>;
}

export function Fact({ term, children, className }: { term: string; children: ReactNode; className?: string }) {
  return (
    <>
      <dt className="text-ink-3">{term}</dt>
      <dd className={cx("min-w-0", className)}>{children}</dd>
    </>
  );
}

// ---- Dialog ---------------------------------------------------------------------------

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `box` while it is open, then puts focus back where it was. */
function useModalFocus(box: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    // Where focus was, then everything around it, in case it is gone by the time this closes.
    const from: HTMLElement[] = [];
    for (let e = document.activeElement; e instanceof HTMLElement && e !== document.body; e = e.parentElement) {
      from.push(e);
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      const dialog = box.current;
      if (e.key !== "Tab" || !dialog) return;
      const inside = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = inside[0];
      const last = inside[inside.length - 1];
      const at = document.activeElement;
      // A button that became disabled drops focus outside; bring it back in.
      const outside = !dialog.contains(at) || at === dialog;
      if (!first || !last) {
        e.preventDefault();
        dialog.focus();
      } else if (outside || at === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const back = from.find((e) => e.isConnected);
      if (!back) return;
      // A surrounding block cannot take focus unless told it may.
      if (back !== from[0] && !back.hasAttribute("tabindex")) back.tabIndex = -1;
      back.focus();
    };
  }, [box]);
}

/**
 * A modal surface over a blurred page: the look, the ARIA wiring, Tab kept inside and focus
 * returned on closing. The caller decides where focus starts and what closes it. Rendered
 * into `document.body`, so no animated or blurred ancestor can trap its position.
 */
export function Dialog({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useModalFocus(box);
  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-fade items-center justify-center bg-scrim p-6 backdrop-blur-sm">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx(
          "flex max-h-full w-full max-w-2xl animate-pop flex-col rounded-panel border border-line-strong bg-raised p-6 shadow-raised backdrop-blur-xl",
          className,
        )}
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
