// Bundles each entry point into dist/ and copies static files.
// Content scripts can't be ES modules, so everything is built as IIFE.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');
// Release builds are minified with no source maps. `npm run watch` and
// `npm run build:dev` keep readable output and source maps for debugging.
const dev = watch || process.argv.includes('--dev');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('static', 'dist', { recursive: true });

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

const options = {
  entryPoints: {
    background: 'src/background/index.ts',
    content: 'src/content/entry.ts',
    popup: 'src/popup/index.ts',
    options: 'src/options/index.ts',
    offscreen: 'src/offscreen/index.ts',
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
  await esbuild.build(options);
}
