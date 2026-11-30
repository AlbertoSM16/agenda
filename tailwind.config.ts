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
      colors: {
        surface: "#F8F9FA",
      },
      boxShadow: {
        minimal: "0 1px 2px 0 rgba(0, 0, 0, 0.03)",
        modal: "0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.02)",
      },
    },
  },
  plugins: [],
} satisfies Config;
