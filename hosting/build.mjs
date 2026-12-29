import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
await mkdir('dist/server', { recursive: true })
await mkdir('dist/.openai', { recursive: true })
const places = JSON.parse(await readFile('us-zips.json', 'utf8'))
const cells = {}
for (const row of JSON.parse(await readFile('dg-stores.json', 'utf8'))) {
  const [, , , lat, lon] = row
  const key = Math.floor(lat) + ',' + Math.floor(lon)
  ;(cells[key] ??= []).push(row)
}
const library = await readFile('webpush.bundle.js', 'utf8')
const icon = (await readFile('AppIcon.png')).toString('base64')
const src =
  library + '\nconst iconData=' + JSON.stringify(icon) + ';\n' + (await readFile('index.js', 'utf8'))
await writeFile(
  'dist/server/index.js',
  src + '\nconst zipPlaces=' + JSON.stringify(places) + ';\nconst storeGrid=' + JSON.stringify(cells) + ';\n',
)
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json')
