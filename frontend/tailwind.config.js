/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        parchment: "#F9F8F6",       /* Main background */
        mahogany: {
            DEFAULT: "#4A3728",     /* Main Brand buttons and dark headers */
            dark: "#3B2C20"
        },
        gold: {
            DEFAULT: "#D4AF37",     /* Accents, warnings, bids */
            muted: "#8C7A53"
        },
        charcoal: "#2C2A29",        /* Main text */
        muted: "#7A7571",           /* Sub text */
        borderline: "#E5E0D8"       /* Subtle borders */
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'serif'],  /* Luxury Headings */
        sans: ['"Inter"', 'sans-serif']          /* Body Text */
      }
    },
  },
  plugins: [],
}
