/* theme.js — one Tailwind theme for every page. Load right after the Tailwind CDN script.
   Radius scale: 10px for controls, 14px for surfaces, full for status pills and avatars. */
tailwind.config = {
  theme: {
    extend: {
      fontFamily: { sans: ['"Public Sans"', 'system-ui', 'sans-serif'] },
      borderRadius: {
        sm: '6px', DEFAULT: '10px', md: '10px', lg: '10px', xl: '10px',
        '2xl': '14px', '3xl': '14px',
      },
      colors: {
        navy: { DEFAULT: '#17365c', dark: '#0f2744', soft: '#e9eff6' },
      },
    },
  },
};
