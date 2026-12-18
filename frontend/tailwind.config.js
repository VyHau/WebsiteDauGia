/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        parchment: {
          light: "#FDFBF7",
          DEFAULT: "#FAF7F2",       /* Main background porcelain cream */
          dark: "#EFEAE2"
        },
        mahogany: {
          light: "#5E4839",
          DEFAULT: "#4A3728",     /* Main Brand buttons and dark headers */
          dark: "#3B2C20",
          deep: "#231B15"         /* Footer and deep luxury panels */
        },
        gold: {
          light: "#EAD49B",
          DEFAULT: "#C5A059",     /* Luxury warm gold */
          bright: "#D4AF37",      /* Accents, warnings, bids */
          dark: "#9E7B35",
          muted: "#8C7A53"
        },
        seal: {
          DEFAULT: "#C2410C",     /* Antique red seal stamp */
          dark: "#991B1B"
        },
        charcoal: {
          DEFAULT: "#2C2623",     /* Main luxury text */
          light: "#3F3935",
          muted: "#5A524D"
        },
        muted: "#7D756E",          /* Sub text */
        borderline: {
          DEFAULT: "#E5DFD5",     /* Subtle antique borders */
          light: "#F0EBE3",
          gold: "#DFC99E"
        }
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],  /* Luxury Headings */
        sans: ['"Inter"', 'system-ui', 'sans-serif'],       /* Body Text */
        mono: ['"SF Mono"', 'Menlo', 'monospace']
      },
      boxShadow: {
        'luxury': '0 10px 30px -10px rgba(44, 38, 35, 0.08)',
        'luxury-lg': '0 20px 40px -15px rgba(44, 38, 35, 0.12)',
        'gold-glow': '0 0 25px -5px rgba(197, 160, 89, 0.3)'
      },
      animation: {
        'fade-in': 'fadeIn 0.4s ease-out',
        'marquee': 'marquee 25s linear infinite',
        'marquee-fast': 'marquee 12s linear infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(-4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        marquee: {
          '0%': { transform: 'translateX(0%)' },
          '100%': { transform: 'translateX(-50%)' },
        },
      },
    },
  },
  plugins: [],
}

