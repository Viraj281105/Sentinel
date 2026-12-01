import { Check, Palette } from "lucide-react";
import { ACCENTS, THEMES, setAppearance, useAppearance, type Theme } from "../lib/appearance";
import { cx } from "../lib/cx";
import { Note, Panel, Subheading, Switch } from "./ui";

/** A small drawing of each theme. The colours are the themes' own, so they do not follow the current one. */
function Preview({ theme }: { theme: Theme }) {
  const half = (light: boolean) => (
    <span className="flex flex-1 gap-1 p-1.5" style={{ background: light ? "#e9edf6" : "#070a12" }}>
      <span className="w-1/4 rounded-sm" style={{ background: light ? "#ffffff" : "#161c2c" }} />
      <span className="flex flex-1 flex-col gap-1">
        <span className="flex-1 rounded-sm" style={{ background: light ? "#ffffff" : "#161c2c" }} />
        <span className="h-1.5 w-2/3 rounded-full bg-accent-fill" />
      </span>
    </span>
  );
  return (
    <span className="flex h-16 overflow-hidden rounded-[0.5rem] border border-line" aria-hidden>
      {theme === "system" ? (
        <>
          {half(false)}
          {half(true)}
        </>
      ) : (
        half(theme === "light")
      )}
    </span>
  );
}

/** Theme, accent colour and comfort settings. Applied at once and kept for this Windows account. */
export function AppearancePanel() {
  const { appearance, system } = useAppearance();
  return (
    <Panel title="Appearance" icon={Palette}>
      <fieldset>
        <legend className="sr-only">Theme</legend>
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map((t) => {
            const chosen = appearance.theme === t.id;
            return (
              <label
                key={t.id}
                className={cx(
                  "flex cursor-pointer flex-col gap-2 rounded-control border p-2.5 transition-colors duration-150",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                  chosen ? "border-accent bg-accent-soft" : "border-line-strong hover:border-control",
                )}
              >
                <Preview theme={t.id} />
                <span className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="theme"
                    value={t.id}
                    checked={chosen}
                    onChange={() => setAppearance({ theme: t.id })}
                    className="mt-1 accent-(--s-accent-fill)"
                  />
                  <span>
                    <span className="block font-medium">{t.label}</span>
                    <span className="block text-xs text-ink-2">{t.detail}</span>
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-5">
        <legend>
          <Subheading>Accent colour</Subheading>
        </legend>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => {
            const chosen = appearance.accent === a.id;
            return (
              <label
                key={a.id}
                className={cx(
                  "flex cursor-pointer items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-sm transition-colors duration-150",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                  chosen ? "border-accent bg-accent-soft font-medium" : "border-line-strong text-ink-2 hover:border-control",
                )}
              >
                <input
                  type="radio"
                  name="accent"
                  value={a.id}
                  checked={chosen}
                  onChange={() => setAppearance({ accent: a.id })}
                  className="sr-only"
                />
                {/* The swatch takes its colour from the accent's own tokens. */}
                <span className={cx("swatch flex size-5 items-center justify-center rounded-full", `swatch-${a.id}`)}>
                  {/* Near-black reads on all five samples. */}
                  {chosen && <Check className="size-3.5" style={{ color: "#04070d" }} strokeWidth={3} aria-hidden />}
                </span>
                {a.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-5 space-y-4 border-t border-line pt-4">
        <Switch
          label="Reduce motion"
          detail={
            system.reducedMotion
              ? "On, because Windows has animation effects turned off."
              : "Stops entrance and progress animations."
          }
          checked={appearance.reduceMotion || system.reducedMotion}
          disabled={system.reducedMotion}
          onChange={(v) => setAppearance({ reduceMotion: v })}
        />
        <Switch
          label="Reduce transparency"
          detail={
            system.reducedTransparency
              ? "On, because Windows has transparency effects turned off."
              : "Solid panels without glows or blur."
          }
          checked={appearance.reduceTransparency || system.reducedTransparency}
          disabled={system.reducedTransparency}
          onChange={(v) => setAppearance({ reduceTransparency: v })}
        />
        <Note fine>Appearance is saved for this Windows account and takes effect at once.</Note>
      </div>
    </Panel>
  );
}
