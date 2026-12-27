import { inputMoney, normalize, conditions, finish } from './model.ts'
import type { Product, Lot, Condition } from './model.ts'

function readRows(body: string) {
  if (body.length > 12_000_000) throw Error('Choose a CSV under 12 MB.')
  const text = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rows: string[][] = []
  let current: string[] = [],
    field = '',
    quoted = false
  for (let i = 0; i <= text.length; i++) {
    const ch = i === text.length ? '\n' : text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (ch === ',' || ch === '\n')) {
      current.push(field.trim())
      field = ''
      if (ch === '\n') {
        if (current.some(Boolean)) rows.push(current)
        current = []
      }
    } else field += ch
  }
  if (quoted) throw Error('This CSV has an unclosed quote.')
  return rows
}
const fix = (s: string) =>
  normalize(s)
    .replace(/\bholofoil\b/g, 'holo')
    .replaceAll(' ', '')
const unescape = (s: string) => s.replace(/^'(?=[=+@\s-])/, '')
export const signature = (l: Lot) => [l.product, l.variant, l.condition, l.grade].join(':')
export function readCollection(body: string, catalog: Map<number, Product>) {
  const [headers, ...rows] = readRows(body)
  if (!headers || !rows.length) throw Error('Choose a collection CSV with a header and at least one entry.')
  const names = headers.map(normalize)
  if (
    !['comps id', 'product id', 'tcgplayer id'].some((x) => names.includes(x)) &&
    !(names.includes('name') && names.includes('set') && names.includes('number'))
  )
    throw Error('Expected Comps ID, Product ID or Name, Set and Number columns.')
  if (names.includes('sold') && names.includes('gross'))
    throw Error('Sales spreadsheets cannot be imported as holdings.')
  const accepted: Lot[] = [],
    rejected: string[] = []
  let lookup: Map<string, Product[]> | undefined
  rows.forEach((row, i) => {
    const get = (...fields: string[]) => fields.map((n) => row[names.indexOf(n)]).find(Boolean) || ''
    const raw = get('comps id', 'product id', 'tcgplayer id').replace(/^(tcg|sealed):/i, '')
    let card = /^\d+$/.test(raw) ? catalog.get(Number(raw)) : undefined
    const label = unescape(get('name', 'product name'))
    const reject = (reason: string) =>
      rejected.push('Row ' + (i + 2) + ' · ' + (label || raw || 'Unknown card') + ' · ' + reason)
    if (!card && label && get('set') && get('number')) {
      if (!lookup) {
        lookup = new Map()
        for (const p of catalog.values()) {
          const k = normalize([p.name, p.set, p.number].join(' '))
          const list = lookup.get(k) ?? []
          list.push(p)
          lookup.set(k, list)
        }
      }
      const options = lookup.get(normalize([label, get('set'), get('number')].join(' '))) ?? []
      if (options.length === 1) card = options[0]
    }
    if (!card) return reject('No unique product match')
    const lang = get('language').toLowerCase()
    if (lang && !(card.type === 'ja' ? ['ja', 'jp', 'japanese'] : ['en', 'english']).includes(lang))
      return reject('Check language')
    const printing = fix(get('printing'))
    const variant =
      card.variants.find((v) => fix(finish(v[0])) === printing || fix(v[0]) === printing) ??
      (card.variants.length === 1 && ['', 'standard', 'normal'].includes(printing)
        ? card.variants[0]
        : undefined)
    if (!variant) return reject('Check printing')
    const count = Number(get('quantity', 'count', 'total quantity') || '1')
    if (!Number.isInteger(count) || count < 1 || count > 9999) return reject('Check quantity')
    const grade = [get('grader'), get('grade')].filter(Boolean).join(' ')
    const cond = get('condition')
    const condition =
      card.type === 'sealed' ? 'Sealed' : grade ? 'Graded' : ((cond.toUpperCase() || 'NM') as Condition)
    if (condition !== 'Sealed' && (!conditions.includes(condition) || (condition === 'Graded' && !grade)))
      return reject('Check condition or grade')
    const paid = get('paid each'),
      value = get('my value', 'your value')
    if ((paid && inputMoney(paid) == null) || (value && inputMoney(value) == null))
      return reject('Check cost or estimate')
    const date = Date.parse(get('date added'))
    accepted.push({
      id: crypto.randomUUID(),
      product: card.id,
      variant: variant[0],
      condition,
      count,
      paid: inputMoney(paid),
      value: grade ? inputMoney(value) : undefined,
      grade,
      binder: unescape(get('binder')) || 'Main',
      added: Number.isFinite(date) ? date : Date.now(),
    })
  })
  return { accepted, rejected }
}
