import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import nativeLevel from './src/native-level.json';

// Which build this is: the commit on GitHub Actions, "dev" on your own computer.
// The Android app compares it with the website's version.json to update itself.
const build = process.env.GITHUB_SHA ?? 'dev';

/** Writes dist/version.json, which the Android app checks for a newer version. */
const versionFile = (): Plugin => ({
  name: 'stacks-version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build, nativeLevel: nativeLevel.level }) });
  },
});

// `npm run build` makes one self-contained file (dist/index.html) that opens
// by double-clicking it, no server needed.
export default defineConfig({
  plugins: [react(), viteSingleFile(), versionFile()],
  define: { 'import.meta.env.VITE_STACKS_BUILD': JSON.stringify(build) },
});
