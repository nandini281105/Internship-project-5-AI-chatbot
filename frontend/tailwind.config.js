/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx}", "./components/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
      },
      colors: {
        ink: "var(--text)",
        mute: "var(--muted)",
        line: "var(--line)",
        panel: "var(--panel)",
        canvas: "var(--bg)",
        accent: "var(--accent)",
      },
    },
  },
  plugins: [],
};
