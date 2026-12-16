import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
          soft: "hsl(var(--success-soft))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
          soft: "hsl(var(--warning-soft))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
          soft: "hsl(var(--info-soft))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
          soft: "hsl(var(--destructive-soft))",
        },
        highlight: {
          DEFAULT: "hsl(var(--highlight))",
          foreground: "hsl(var(--highlight-foreground))",
          soft: "hsl(var(--highlight-soft))",
        },
        brand: {
          50: "hsl(var(--brand-50) / <alpha-value>)",
          100: "hsl(var(--brand-100) / <alpha-value>)",
          200: "hsl(var(--brand-200) / <alpha-value>)",
          300: "hsl(var(--brand-300) / <alpha-value>)",
          400: "hsl(var(--brand-400) / <alpha-value>)",
          500: "hsl(var(--brand-500) / <alpha-value>)",
          600: "hsl(var(--brand-600) / <alpha-value>)",
          700: "hsl(var(--brand-700) / <alpha-value>)",
          800: "hsl(var(--brand-800) / <alpha-value>)",
          900: "hsl(var(--brand-900) / <alpha-value>)",
          950: "hsl(var(--brand-950) / <alpha-value>)",
        },
        sand: {
          50: "hsl(var(--sand-50) / <alpha-value>)",
          100: "hsl(var(--sand-100) / <alpha-value>)",
          200: "hsl(var(--sand-200) / <alpha-value>)",
          300: "hsl(var(--sand-300) / <alpha-value>)",
          400: "hsl(var(--sand-400) / <alpha-value>)",
          500: "hsl(var(--sand-500) / <alpha-value>)",
          600: "hsl(var(--sand-600) / <alpha-value>)",
          700: "hsl(var(--sand-700) / <alpha-value>)",
          800: "hsl(var(--sand-800) / <alpha-value>)",
          900: "hsl(var(--sand-900) / <alpha-value>)",
          950: "hsl(var(--sand-950) / <alpha-value>)",
        },
        pay: {
          foreground: "hsl(var(--pay-foreground))",
          cash: { DEFAULT: "hsl(var(--pay-cash))", soft: "hsl(var(--pay-cash-soft))" },
          orange: { DEFAULT: "hsl(var(--pay-orange))", soft: "hsl(var(--pay-orange-soft))" },
          mtn: { DEFAULT: "hsl(var(--pay-mtn))", soft: "hsl(var(--pay-mtn-soft))" },
          wave: { DEFAULT: "hsl(var(--pay-wave))", soft: "hsl(var(--pay-wave-soft))" },
          moov: { DEFAULT: "hsl(var(--pay-moov))", soft: "hsl(var(--pay-moov-soft))" },
          mpesa: { DEFAULT: "hsl(var(--pay-mpesa))", soft: "hsl(var(--pay-mpesa-soft))" },
          card: { DEFAULT: "hsl(var(--pay-card))", soft: "hsl(var(--pay-card-soft))" },
          credit: { DEFAULT: "hsl(var(--pay-credit))", soft: "hsl(var(--pay-credit-soft))" },
        },
        chart: {
          1: "hsl(var(--chart-1))",
          2: "hsl(var(--chart-2))",
          3: "hsl(var(--chart-3))",
          muted: "hsl(var(--chart-muted))",
          grid: "hsl(var(--chart-grid))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
          muted: "hsl(var(--sidebar-muted))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(var(--radius) + 4px)",
        "2xl": "calc(var(--radius) + 8px)",
        "3xl": "calc(var(--radius) + 14px)",
      },
      fontSize: {
        micro: "10px",
        fine: "11px",
        // Échelle Sahel Pro : xs→display (les tailles Tailwind standard restent valides)
        display: ["2.25rem", { lineHeight: "1.05", letterSpacing: "-0.02em", fontWeight: "800" }],
        "amount-lg": ["2rem", { lineHeight: "1.1", letterSpacing: "-0.02em", fontWeight: "800" }],
      },
      zIndex: {
        sticky: "20",
        sidebar: "40",
        overlay: "50",
        toast: "100",
      },
      transitionDuration: {
        fast: "120ms",
        base: "160ms",
        slow: "200ms",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
      spacing: {
        'touch': '56px',
        'drawer-handle': '100px',
        'filter-sm': '90px',
        'filter-md': '130px',
        'filter-lg': '160px',
        'filter-xl': '220px',
        'dropdown-min': '8rem',
        'touch-btn-h': '64px',
        'touch-btn-w': '80px',
      },
      maxWidth: {
        'filter-sm': '140px',
        'filter-md': '260px',
        'filter-lg': '280px',
        'toast': '420px',
      },
      maxHeight: {
        'scroll': '300px',
        'dropdown': '28rem',
        'scroll-lg': '400px',
      },
      fontFamily: {
        sans: ["'Plus Jakarta Sans'", "system-ui", "-apple-system", "'Segoe UI'", "Roboto", "sans-serif"],
      },
      boxShadow: {
        soft: "var(--shadow-soft)",
        medium: "var(--shadow-medium)",
        strong: "var(--shadow-strong)",
        glow: "var(--shadow-glow)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "slide-up": {
          from: { opacity: "0", transform: "translateY(20px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.95)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        pulse: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.5s ease-out forwards",
        "slide-up": "slide-up 0.6s ease-out forwards",
        "scale-in": "scale-in 0.3s ease-out forwards",
        float: "float 3s ease-in-out infinite",
        pulse: "pulse 2s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
