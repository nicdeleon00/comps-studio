import test from 'node:test'
import assert from 'node:assert/strict'
import { timingSafeEqual } from 'node:crypto'
import gateway from '../hosting/index.js'
test('only the active publication can restore the previous website, keeping current prices', async () => {
  crypto.subtle.timingSafeEqual ??= timingSafeEqual
  let active = { release: '3-1', previous: '2-1' }
  const env = {
    STUDIO_PUBLISH_KEY: 'a'.repeat(64),
    BUCKET: {
      async get(path) {
        return { json: () => active, body: path, httpEtag: 'example' }
      },
      async head(path) {
        return path === 'releases/2-1/index.html'
      },
      async put(path, bytes) {
        assert.equal(path, 'active.json')
        active = JSON.parse(bytes)
      },
    },
  }
  const post = (release, key = env.STUDIO_PUBLISH_KEY) =>
    gateway.fetch(
      new Request('https://localhost/_studio/rollback?release=' + release, {
        method: 'POST',
        headers: { 'X-Studio-Key': key },
      }),
      env,
    )
  assert.equal((await post('3-1', '')).status, 403)
  assert.equal((await post('1-1')).status, 409)
  assert.equal((await post('3-1')).status, 200)
  const read = async (path) => (await gateway.fetch(new Request('https://localhost/' + path), env)).text()
  assert.equal(await read(''), 'releases/2-1/index.html')
  assert.equal(await read('feed/status.json'), 'releases/3-1/feed/status.json')
})
