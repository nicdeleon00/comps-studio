import { readFileSync as read, readdirSync, writeFileSync } from 'node:fs'
const text = (path) => read('dist/' + path, 'utf8')
const url = (path, mime) => 'data:' + mime + ';base64,' + read('dist/' + path).toString('base64')
const paths = readdirSync('dist/assets')
const mark = url('mark.svg', 'image/svg+xml')
const js = text('assets/' + paths.find((x) => x.endsWith('.js')))
  .replaceAll('./mark.svg', mark)
  .replaceAll('</script', '<\\/script')
const css = text('assets/' + paths.find((x) => x.endsWith('.css')))
  .replaceAll('../sunset.png', url('sunset.png', 'image/png'))
  .replace(/url\(\.\/([^)]+\.woff2)\)/g, (_, font) => 'url(' + url('assets/' + font, 'font/woff2') + ')')
const feeds = readdirSync('dist/feed')
  .filter((f) => f.endsWith('.json'))
  .map((file) => {
    const contents = text('feed/' + file).replaceAll('<', '\\u003c')
    return '<script type="application/json" id="./feed/' + file + '">' + contents + '</script>'
  })
const art = Object.fromEntries(
  readdirSync('dist/art')
    .filter((f) => f.endsWith('.jpg'))
    .map((file) => ['./art/' + file, url('art/' + file, 'image/jpeg')]),
)
const html =
  text('index.html').split('<link rel="icon"')[0] +
  '<link rel="icon" href="' +
  mark +
  '"><style>' +
  css +
  '</style></head><body style="background:#101113;margin:0">' +
  '<div id="root"></div>' +
  feeds.join('') +
  '<script>window.compsBundle=' +
  JSON.stringify(art) +
  '</script><script type="module">' +
  js +
  '</script></body></html>'
writeFileSync('Comps.html', html)
console.log('Wrote Comps.html · ' + (Buffer.byteLength(html) / 1e6).toFixed(1) + ' MB')
