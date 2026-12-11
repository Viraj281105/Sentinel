// The shared building blocks. Pages use these rather than repeating class strings, so a
// change of look happens here and in index.css. Colours are tokens (see index.css).
import { AlertTriangle, CircleAlert, Info, Loader2, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "../lib/cx";
import type { Tone } from "../lib/tone";
import { lastTab } from "../lib/tabMemory";
import { useModalFocus } from "./useModalFocus";

export type { Tone };

// ---- Text ---------------------------------------------------------------------------

export function PageHeader({
  title,
  subtitle,
  info,
  actions,
}: {
  title: string;
  /** One short line. Anything longer belongs in `info`. */
  subtitle: string;
  /** More about the page, behind an (i) button beside the title. */
  info?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex items-end gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="text-[1.6rem] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
          {info && <InfoTip label={`About ${title}`}>{info}</InfoTip>}
        </div>
        <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>
      </div>
      {actions}
    </header>
  );
}

/**
 * An (i) button that shows an explanation on hover, focus or click. The text is always in the
 * page for assistive technology (the button is described by it); the floating copy is drawn
 * into `document.body` so no scrolling panel can clip it.
 */
export function InfoTip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const shown = open || pinned;

  useLayoutEffect(() => {
    if (!shown || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const left = Math.min(Math.max(12, r.left + r.width / 2 - width / 2), window.innerWidth - width - 12);
    const below = r.bottom + 8;
    setPos(
      below + 140 > window.innerHeight
        ? { left, width, bottom: window.innerHeight - r.top + 8 }
        : { left, width, top: below },
    );
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!button.current?.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [shown]);

  return (
    <span className={cx("inline-flex align-middle", className)}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-describedby={id}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setPinned((p) => !p)}
        className="inline-flex size-5 cursor-help items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
      <span id={id} className="sr-only">
        {children}
      </span>
      {shown &&
        createPortal(
          <span
            aria-hidden
            style={{ position: "fixed", ...pos }}
            className="z-[60] animate-fade rounded-control border border-line-strong bg-raised px-3 py-2 text-left text-xs leading-relaxed font-normal tracking-normal text-ink-2 shadow-raised backdrop-blur-xl"
          >
            {children}
          </span>,
          document.body,
        )}
    </span>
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
  /** One or two sentences about the section, shown from an (i) button beside the title. */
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
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold tracking-[-0.005em]">{title}</h2>
            {description && (
              <InfoTip label={`About ${typeof title === "string" ? title : "this section"}`}>{description}</InfoTip>
            )}
          </div>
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
  idBase,
}: {
  label: string;
  tabs: { id: T; label: string; icon?: LucideIcon; badge?: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  /** When the caller draws a tab panel: ids `${idBase}-tab-${id}` and `${idBase}-panel`. */
  idBase?: string;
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
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={idBase ? `${idBase}-tab-${t.id}` : undefined}
            aria-controls={idBase && selected ? `${idBase}-panel` : undefined}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cx(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-[0.45rem] px-3 py-1 text-sm transition-colors duration-150",
              selected ? "bg-accent-soft font-medium text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {Icon && <Icon className={cx("size-3.5 shrink-0", selected && "text-accent")} aria-hidden />}
            {t.label}
            {t.badge !== undefined && t.badge !== null && (
              <span className="rounded-full bg-surface-2 px-1.5 text-[11px] text-ink-2 tabular-nums">{t.badge}</span>
            )}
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

const TILE_ICON: Record<Tone, string> = {
  accent: "bg-accent-soft text-accent",
  neutral: "bg-surface-2 text-ink-2",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

/**
 * One headline figure with an icon: the strip of these at the top of a page says the most
 * important things before any panel does. `hint` is a short line under the figure; longer
 * explanations go in `info`.
 */
export function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  info,
  tone = "accent",
  action,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  info?: ReactNode;
  tone?: Tone;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cx("flex min-w-0 items-start gap-3 p-4", className)}>
      <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-control", TILE_ICON[tone])}>
        <Icon className="size-[1.1rem]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <p className="truncate text-xs text-ink-3">{label}</p>
          {info && <InfoTip label={`About ${label}`}>{info}</InfoTip>}
        </div>
        <p className="truncate text-xl leading-tight font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 truncate text-xs text-ink-2">{hint}</p>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </Card>
  );
}

/** A row of `StatTile`s that wraps on narrow windows. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("stagger mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4", className)}>{children}</div>;
}

export interface Section<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** A small count or figure beside the label. */
  badge?: ReactNode;
  render: () => ReactNode;
}

/**
 * Splits a long page into tabs, one screen each. Only the chosen tab is rendered, so work a
 * tab does when it appears (reading the disk, asking the backend) waits until it is opened.
 */
export function SectionTabs<T extends string>({
  id,
  label,
  sections,
  initial,
}: {
  /** Remembers the chosen tab under this name for as long as Sentinel is open. */
  id: string;
  label: string;
  sections: Section<T>[];
  initial?: T;
}) {
  const fallback = initial ?? sections[0]?.id;
  const remembered = lastTab.get(id) as T | undefined;
  const [value, setValue] = useState<T | undefined>(
    remembered && sections.some((s) => s.id === remembered) ? remembered : fallback,
  );
  const base = useId();
  const current = sections.find((s) => s.id === value) ?? sections[0];
  if (!current) return null;
  const choose = (next: T) => {
    lastTab.set(id, next);
    setValue(next);
  };
  return (
    <div>
      <div className="mb-4 overflow-x-auto">
        <Tabs
          label={label}
          idBase={base}
          tabs={sections.map((s) => ({ id: s.id, label: s.label, icon: s.icon, badge: s.badge }))}
          value={current.id}
          onChange={choose}
        />
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-tab-${current.id}`}
        key={current.id}
        className="animate-fade"
      >
        {current.render()}
      </div>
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
