import { useState } from "react";
import {
  readTextSize,
  readTheme,
  saveTextSize,
  saveTheme,
  TEXT_SIZES,
  THEME_CHOICES,
  type TextSize,
  type ThemeChoice,
} from "./theme";

const LABEL: Record<ThemeChoice, string> = {
  light: "☀ Light",
  auto: "Auto",
  dark: "☾ Dark",
};
const TITLE: Record<ThemeChoice, string> = {
  light: "Always light",
  auto: "Follow this phone or computer setting",
  dark: "Always dark",
};

const SIZE_LABEL: Record<TextSize, string> = {
  normal: "A",
  large: "A+",
  xlarge: "A++",
};
const SIZE_TITLE: Record<TextSize, string> = {
  normal: "Normal text",
  large: "Large text",
  xlarge: "Extra large text",
};

/** Text size switch (A / A+ / A++), remembered on this device only. */
export function TextSizeSwitch() {
  const [size, setSize] = useState<TextSize>(readTextSize);
  return (
    <div
      className="seg theme-switch text-switch no-print"
      role="group"
      aria-label="Text size"
    >
      {TEXT_SIZES.map((z) => (
        <button
          key={z}
          type="button"
          aria-pressed={size === z}
          title={SIZE_TITLE[z]}
          onClick={() => {
            saveTextSize(z);
            setSize(z);
          }}
        >
          {SIZE_LABEL[z]}
        </button>
      ))}
    </div>
  );
}

/** Light / Auto / Dark switch. The choice is remembered on this device only. */
export function ThemeSwitch({ className = "" }: { className?: string }) {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  return (
    <>
      <TextSizeSwitch />
      <div
        className={`seg theme-switch no-print ${className}`}
        role="group"
        aria-label="Colour mode"
      >
        {THEME_CHOICES.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={choice === c}
            title={TITLE[c]}
            onClick={() => {
              saveTheme(c);
              setChoice(c);
            }}
          >
            {LABEL[c]}
          </button>
        ))}
      </div>
    </>
  );
}
