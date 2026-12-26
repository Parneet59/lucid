// Bundles each entry point into dist/ and copies static files.
// Content scripts can't be ES modules, so everything is built as IIFE.
import * as esbuild from 'esbuild';
import { writePrivacy } from './privacy.mjs';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
// Release builds are minified with no source maps. `npm run watch` and
// `npm run build:dev` keep readable output and source maps for debugging.
const dev = watch || process.argv.includes('--dev');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('static', 'dist', { recursive: true });
writePrivacy();

// Reader fonts (OFL-1.1), served to pages as web-accessible resources.
const FONTS = {
  'atkinson-hyperlegible': ['latin-400-normal', 'latin-700-normal', 'latin-400-italic'],
  opendyslexic: ['latin-400-normal', 'latin-700-normal', 'latin-400-italic'],
  // Lucid's own UI font (Clean Slate theme: Inter), used by all its panels.
  inter: ['latin-400-normal', 'latin-500-normal', 'latin-600-normal', 'latin-700-normal'],
};
mkdirSync('dist/fonts', { recursive: true });
for (const [pkg, variants] of Object.entries(FONTS)) {
  for (const v of variants) {
    const file = `${pkg}-${v}.woff2`;
    cpSync(`node_modules/@fontsource/${pkg}/files/${file}`, `dist/fonts/${file}`);
  }
}

// Licenses for everything shipped in dist/: the fonts above, the icons, and the libraries esbuild bundles.
// Written to dist/licenses.txt, which Settings → About links to. When a bundled package is
// added, add it here (scripts/licenses/ holds texts for packages that don't ship their own).
const CREDITS = [
  ['Inter', '@fontsource/inter'],
  ['Atkinson Hyperlegible', '@fontsource/atkinson-hyperlegible'],
  ['OpenDyslexic', '@fontsource/opendyslexic'],
  ['Hugeicons', '@hugeicons/core-free-icons'],
  ['Readability', '@mozilla/readability'],
  ['Zag', '@zag-js/core'],
  ['Floating UI', '@floating-ui/dom'],
  ['Anthropic TypeScript SDK', '@anthropic-ai/sdk'],
  ['OpenTelemetry API', '@opentelemetry/api'],
  ['Standard Webhooks', 'standardwebhooks', 'scripts/licenses/standardwebhooks.txt'],
  ['StableLib base64', '@stablelib/base64'],
  ['fast-sha256', 'fast-sha256'],
  ['proxy-compare', 'proxy-compare'],
];
const licenseFile = (pkg) => {
  for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license']) {
    const path = `node_modules/${pkg}/${f}`;
    if (existsSync(path)) return path;
  }
  throw new Error(`No license file for ${pkg}: add one to scripts/licenses/ and to CREDITS`);
};
const notices = CREDITS.map(([name, pkg, file]) => {
  const { version, license } = JSON.parse(readFileSync(`node_modules/${pkg}/package.json`, 'utf8'));
  const text = readFileSync(file ?? licenseFile(pkg), 'utf8').trim();
  return `${name} (${pkg} ${version}, ${license})\n${'='.repeat(72)}\n\n${text}\n`;
});
writeFileSync('dist/licenses.txt',
  `Lucid includes the following third-party fonts, icons and code. Their licenses follow.\n\n${notices.join('\n\n')}`);

const options = {
  entryPoints: {
    background: 'src/background/index.ts',
    content: 'src/content/entry.ts',
    popup: 'src/popup/index.ts',
    options: 'src/options/index.ts',
    offscreen: 'src/offscreen/index.ts',
    'voice-setup': 'src/voicesetup/index.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome114',
  minify: !dev,
  sourcemap: dev ? 'linked' : false,
  legalComments: dev ? 'inline' : 'eof',
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('Watching for changes. Reload the extension in chrome://extensions after each rebuild.');
} else {
  const { metafile } = await esbuild.build({ ...options, metafile: true });
  // Every bundled package needs a license in CREDITS (Zag and Floating UI are covered by one entry each).
  const credited = (pkg) => CREDITS.some(([, p]) => p === pkg || p.split('/')[0] === pkg.split('/')[0] && /^@(zag-js|floating-ui)$/.test(p.split('/')[0]));
  const missing = new Set(Object.keys(metafile.inputs)
    .map((f) => f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1])
    .filter((pkg) => pkg && !credited(pkg)));
  if (missing.size) throw new Error(`Bundled without a license in CREDITS: ${[...missing].join(', ')}`);
}
