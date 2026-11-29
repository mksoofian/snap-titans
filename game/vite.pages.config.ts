import { defineConfig } from 'vite';

// Build for the hosted test-play link (GitHub Pages): relative base so it works under /<repo>/,
// and both the level (play.html) and the older free-drive page (index.html).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
    rollupOptions: { input: { main: 'index.html', play: 'play.html' } },
  },
});
