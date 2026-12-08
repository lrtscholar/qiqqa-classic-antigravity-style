import { defineConfig } from '@playwright/test';

/**
 * Multi-persona end-to-end suite. Each project is one researcher persona at their real viewport.
 * Run `npm run build` first; the web server serves the production bundle via `vite preview`.
 * Set PLAYWRIGHT_CHROME_PATH to use a system Chrome instead of the downloaded Chromium.
 */
const personas = [
  { name: 'elena-veteran', width: 2560, height: 1440, scale: 1, theme: 'looseleaf' },
  { name: 'marcus-vim', width: 1366, height: 768, scale: 1, theme: 'looseleaf' },
  { name: 'priya-reviewer', width: 1920, height: 1080, scale: 1, theme: 'qiqqa-blue' },
  { name: 'samira-night-stylus', width: 1180, height: 820, scale: 1, theme: 'll-night-library' },
  { name: 'toby-historian', width: 1440, height: 900, scale: 1, theme: 'warm-parchment' },
  { name: 'mateo-novice', width: 1280, height: 800, scale: 1, theme: 'looseleaf' },
  { name: 'kenji-meta', width: 1920, height: 1080, scale: 1, theme: 'dark-slate' },
  { name: 'hannah-qualitative', width: 1536, height: 864, scale: 1, theme: 'looseleaf' },
  // A 1280×720 laptop panel at 125% OS scaling leaves 1024×576 CSS px; high-contrast palette.
  { name: 'arthur-low-vision', width: 1024, height: 576, scale: 1.25, theme: 'hc-light' },
  { name: 'chloe-pi', width: 1680, height: 1050, scale: 1, theme: 'looseleaf' },
];

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The browser build's offline service worker would answer requests that tests route.
    serviceWorkers: 'block',
    launchOptions: process.env.PLAYWRIGHT_CHROME_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROME_PATH }
      : {},
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: personas.map((p) => ({
    name: p.name,
    metadata: { theme: p.theme },
    use: {
      viewport: { width: p.width, height: p.height },
      deviceScaleFactor: p.scale,
    },
  })),
});
