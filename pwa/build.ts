import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

const publicAssets = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

export function appShell(): Plugin {
  let config: ResolvedConfig;

  return {
    name: 'bbc-log-app-shell',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') this.error('The app shell requires index.html.');

        const files = new Set([index.fileName]);
        const includeChunk = (name: string) => {
          if (files.has(name)) return;
          const chunk = bundle[name];
          if (chunk?.type !== 'chunk') return;
          files.add(name);
          chunk.viteMetadata?.importedCss.forEach((file) => files.add(file));
          chunk.viteMetadata?.importedAssets.forEach((file) => files.add(file));
          chunk.imports.forEach(includeChunk);
          // The demo shell must never fetch the optional Firebase modules.
          if (config.env.VITE_DEMO === 'false') chunk.dynamicImports.forEach(includeChunk);
        };
        for (const file of Object.values(bundle)) {
          if (file.type === 'chunk' && file.isEntry) includeChunk(file.fileName);
        }

        const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');
        const revision = createHash('sha256').update(worker);
        for (const file of [...files].sort()) {
          const asset = bundle[file];
          revision.update(file).update(asset.type === 'chunk' ? asset.code : asset.source);
        }
        for (const file of publicAssets) {
          files.add(file);
          revision.update(file).update(readFileSync(join(config.publicDir, file)));
        }

        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: `const BUILD_ID = '${revision.digest('hex').slice(0, 16)}';\nconst APP_SHELL = ${JSON.stringify([...files].sort())};\n${worker}`,
        });
      },
    },
  };
}
