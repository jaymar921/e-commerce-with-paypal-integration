/**
 * Puts the admin's theme on the page as CSS variables. Each value was
 * checked on the server to be a #rrggbb colour or a number, so it can go
 * straight into a style property without being able to break out of it.
 */

const FONTS = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Black or white, whichever reads better on the given colour. */
function contrastOn(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.45 ? "#111111" : "#ffffff";
}

export function applyTheme(theme) {
  if (!theme) return;
  const root = document.documentElement;
  const set = (name, value) => {
    if (typeof value === "string" && HEX.test(value)) root.style.setProperty(name, value);
  };
  set("--c-primary", theme.primary);
  set("--c-accent", theme.accent);
  set("--c-bg", theme.background);
  set("--c-surface", theme.surface);
  set("--c-text", theme.text);
  set("--c-muted", theme.muted);
  if (HEX.test(theme.primary ?? "")) root.style.setProperty("--c-on-primary", contrastOn(theme.primary));
  if (Number.isInteger(theme.radius)) root.style.setProperty("--radius", `${theme.radius}px`);
  root.style.setProperty("--font", FONTS[theme.font] ?? FONTS.system);
  root.dataset.mode = theme.mode === "dark" ? "dark" : "light";
}

/** A ready made dark palette, for the "Dark" preset on the Appearance tab. */
export const THEME_PRESETS = {
  Light: { mode: "light", primary: "#2563eb", accent: "#f59e0b", background: "#f8fafc", surface: "#ffffff", text: "#0f172a", muted: "#64748b" },
  Dark: { mode: "dark", primary: "#60a5fa", accent: "#fbbf24", background: "#0b1120", surface: "#111827", text: "#e5e7eb", muted: "#9ca3af" },
  Forest: { mode: "light", primary: "#15803d", accent: "#ca8a04", background: "#f6f7f2", surface: "#ffffff", text: "#1c2a1e", muted: "#5b6b5d" },
  Plum: { mode: "light", primary: "#7c3aed", accent: "#ec4899", background: "#faf7ff", surface: "#ffffff", text: "#1e1533", muted: "#6b6580" },
  Mono: { mode: "light", primary: "#111111", accent: "#e11d48", background: "#fafafa", surface: "#ffffff", text: "#111111", muted: "#666666" },
};
