import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import manifest from '../app/manifest';
import { detectInstallPlatform, SERVICE_WORKER_PATH } from '../lib/pwa';
import {
  parseThemePreference,
  resolveTheme,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
} from '../lib/theme';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LEGACY_GREEN_HEXES = [
  '#0c3330',
  '#103f3c',
  '#115c52',
  '#133c37',
  '#14332f',
  '#16332f',
  '#0b3937',
];

const LEGACY_MANIFEST_COLORS = ['#133c37', '#f5f7f4', '#0c3330'];

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('theme preference parsing, resolution, and safe no-flash init script', () => {
  assert.equal(THEME_STORAGE_KEY, 'lifeos-theme');

  assert.equal(parseThemePreference('system'), 'system');
  assert.equal(parseThemePreference('light'), 'light');
  assert.equal(parseThemePreference('dark'), 'dark');
  assert.equal(parseThemePreference(null), 'system');
  assert.equal(parseThemePreference(undefined), 'system');
  assert.equal(parseThemePreference(''), 'system');
  assert.equal(parseThemePreference('sepia'), 'system');
  assert.equal(parseThemePreference('DARK'), 'system');

  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');

  assert.equal(typeof THEME_INIT_SCRIPT, 'string');
  assert.ok(THEME_INIT_SCRIPT.trim().length > 0, 'THEME_INIT_SCRIPT must be non-empty');
  assert.ok(
    THEME_INIT_SCRIPT.includes(THEME_STORAGE_KEY),
    'THEME_INIT_SCRIPT must reference THEME_STORAGE_KEY',
  );
  assert.match(THEME_INIT_SCRIPT, /\btry\s*\{[\s\S]*\}\s*catch\b/);
  assert.doesNotMatch(THEME_INIT_SCRIPT, /\beval\s*\(/);
  assert.doesNotMatch(THEME_INIT_SCRIPT, /\bFunction\s*\(/);
  assert.doesNotMatch(THEME_INIT_SCRIPT, /\binnerHTML\b/);
});

test('PWA install platform detection covers all installation states and UAs', () => {
  assert.equal(SERVICE_WORKER_PATH, '/sw.js');

  assert.equal(
    detectInstallPlatform({
      standalone: true,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/135.0.0.0 Safari/537.36',
    }),
    'installed',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: true,
      hasDeferredPrompt: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    }),
    'installed',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: false,
      hasDeferredPrompt: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/135.0.0.0 Mobile Safari/537.36',
    }),
    'prompt',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    }),
    'ios',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    }),
    'ios',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/135.0.0.0 Mobile Safari/537.36',
    }),
    'android-manual',
  );
  assert.equal(
    detectInstallPlatform({
      standalone: false,
      hasDeferredPrompt: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0',
    }),
    'desktop-manual',
  );
});

test('public/sw.js is strictly non-caching and guards /api/ routes', () => {
  const swPath = path.join(ROOT, 'public', 'sw.js');
  assert.equal(fs.existsSync(swPath), true, 'public/sw.js must exist');
  const source = fs.readFileSync(swPath, 'utf8');

  assert.match(source, /addEventListener\(\s*['"]install['"]/);
  assert.match(source, /addEventListener\(\s*['"]activate['"]/);
  assert.match(source, /addEventListener\(\s*['"]fetch['"]/);
  assert.ok(source.includes('/api/'), 'public/sw.js must explicitly guard against /api/ paths');
  assert.doesNotMatch(source, /\bcaches\b/);
  assert.doesNotMatch(source, /\bCacheStorage\b/);
  assert.doesNotMatch(source, /\bindexedDB\b/);
});

test('web manifest defines standalone LifeOS metadata, non-legacy colors, and purpose=any PNG icons', () => {
  const data = manifest();
  assert.equal(data.name, 'LifeOS');
  assert.equal(data.display, 'standalone');
  assert.equal(data.start_url, '/');
  assert.equal(data.scope, '/');

  const themeColor = (data.theme_color ?? '').toLowerCase();
  const backgroundColor = (data.background_color ?? '').toLowerCase();
  for (const legacy of LEGACY_MANIFEST_COLORS) {
    assert.notEqual(themeColor, legacy, `theme_color must not use legacy color ${legacy}`);
    assert.notEqual(backgroundColor, legacy, `background_color must not use legacy color ${legacy}`);
  }

  const icons = data.icons ?? [];
  for (const size of ['192x192', '512x512']) {
    const match = icons.find(
      icon => icon.sizes === size && icon.type === 'image/png' && icon.purpose === 'any',
    );
    assert.ok(match, `manifest icons must include ${size} image/png with purpose === "any"`);
  }
});

test('app/globals.css defines adaptive Light Editorial Stone and Dark Obsidian Studio tokens', () => {
  const css = readRepoFile('app/globals.css');

  const rootMatch = css.match(/:root\s*\{([^}]*)\}/);
  assert.ok(rootMatch, ':root block must exist in app/globals.css');
  const rootBlock = rootMatch[1];
  for (const token of ['--bg-canvas', '--bg-sidebar', '--bg-surface', '--text-primary', '--accent']) {
    assert.ok(rootBlock.includes(token), `:root must define ${token}`);
  }
  assert.match(rootBlock, /#f7f6f3/i, ':root must use Light Warm Editorial Stone canvas #F7F6F3');
  assert.match(rootBlock, /#c25e3a/i, ':root must use Light accent #C25E3A');

  const darkBlockMatches = [
    ...css.matchAll(/html\[data-theme=["']dark["']\]\s*\{([^}]*)\}/gi),
    ...css.matchAll(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{([\s\S]*?)\n\}/gi),
  ];
  assert.ok(
    darkBlockMatches.length > 0,
    'app/globals.css must define html[data-theme="dark"] or prefers-color-scheme: dark',
  );
  const darkCss = darkBlockMatches.map(match => match[1]).join('\n');
  assert.match(darkCss, /#0e1015/i, 'dark theme must define Obsidian Studio canvas #0E1015');
  assert.match(darkCss, /#e5a23c/i, 'dark theme must define Amber accent #E5A23C');
});

test('no legacy dark-green branding hexes remain in app/globals.css, app/page.tsx, or components/*.tsx', () => {
  const componentsDir = path.join(ROOT, 'components');
  const componentFiles = fs
    .readdirSync(componentsDir)
    .filter(name => name.endsWith('.tsx'))
    .sort()
    .map(name => path.join('components', name));

  const filesToAudit = ['app/globals.css', 'app/page.tsx', ...componentFiles];
  const violations: string[] = [];

  for (const relPath of filesToAudit) {
    const content = readRepoFile(relPath);
    for (const hex of LEGACY_GREEN_HEXES) {
      const pattern = new RegExp(escapeRegExp(hex), 'i');
      if (pattern.test(content)) {
        violations.push(`${relPath}: contains legacy hex ${hex}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found legacy dark-green hexes:\n${violations.join('\n')}`);
});

test('Connections.tsx defers URL.revokeObjectURL via setTimeout and exports IntegrationCards', () => {
  const source = readRepoFile('components/Connections.tsx');

  const downloadIcsStart = source.indexOf('const downloadIcs');
  assert.ok(downloadIcsStart !== -1, 'downloadIcs must exist in components/Connections.tsx');
  const downloadIcsEnd = source.indexOf('const connectGoogle', downloadIcsStart);
  const downloadIcsBody = source.slice(downloadIcsStart, downloadIcsEnd === -1 ? undefined : downloadIcsEnd);

  assert.doesNotMatch(
    downloadIcsBody,
    /finally\s*\{[^}]*URL\.revokeObjectURL\s*\(/s,
    'downloadIcs must not call URL.revokeObjectURL synchronously inside finally',
  );
  assert.match(
    downloadIcsBody,
    /setTimeout\s*\([\s\S]*URL\.revokeObjectURL\s*\(/,
    'downloadIcs must defer URL.revokeObjectURL using setTimeout',
  );

  assert.match(
    source,
    /export\s+(?:function|const)\s+IntegrationCards\b|export\s*\{[^}]*\bIntegrationCards\b[^}]*\}/,
    'components/Connections.tsx must export IntegrationCards',
  );
});
