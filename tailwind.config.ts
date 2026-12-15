import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "-apple-system", "BlinkMacSystemFont", "system-ui", "sans-serif"],
        // Las cifras van en Inter con números tabulares (ver .font-mono en globals.css).
        mono: ["var(--font-inter)", "-apple-system", "system-ui", "sans-serif"],
      },
      // Los textos pequeños crecen en el móvil (los valores están en globals.css). Usa text-3xs / text-2xs, no text-[10px].
      fontSize: {
        "3xs": "var(--fs-3xs)",
        "2xs": "var(--fs-2xs)",
        xs: ["var(--fs-xs)", { lineHeight: "var(--lh-xs)" }],
      },
      colors: {
        surface: "#F4F5F7",
        // Grises más oscuros que los de Tailwind para dar más contraste: los textos secundarios
        // (400/500) cumplen WCAG AA sobre blanco y los bordes (200/300) se distinguen mejor.
        gray: {
          50: "#F7F8FA",
          100: "#EEF0F3",
          200: "#DADDE2",
          300: "#C2C7CF",
          400: "#6B7280",
          500: "#4B5563",
          600: "#374151",
          700: "#1F2937",
          800: "#1A202C",
          900: "#111827",
          950: "#030712",
        },
      },
      boxShadow: {
        minimal: "0 1px 2px 0 rgba(0, 0, 0, 0.06)",
        modal: "0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.02)",
      },
    },
  },
  plugins: [],
} satisfies Config;
