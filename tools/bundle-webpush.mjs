import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
const license = await Promise.all(
  ['@block65/webcrypto-web-push/LICENSE.md', 'uint8array-extras/license'].map(
    async (f) => await readFile('node_modules/' + f, 'utf8'),
  ),
)
await build({
  stdin: {
    contents: "export {buildPushPayload} from '@block65/webcrypto-web-push'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  globalName: 'WebNotifier',
  format: 'iife',
  banner: { js: '/* ' + license.join('\n') + ' */' },
  minify: true,
  outfile: 'hosting/webpush.bundle.js',
})
