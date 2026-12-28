import { useState } from 'react'
import { Users, RefreshCw, Copy, ArrowLeftRight } from 'lucide-react'
import { useApp, Photo } from './ui.tsx'
import { canRegister, recovery, type Cloud, type Card } from './cloud.ts'
import { money, finish, quote, type Book } from './model.ts'
import { download } from './Collection.tsx'
import './accounts.css'

function Recover({ back }: { back: () => void }) {
  const [email, setEmail] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [done, setDone] = useState(false)
  return (
    <section className="members">
      <h2>Reset password</h2>
      {!done && (
        <form
          key={email}
          onSubmit={async (e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            setBusy(true)
            try {
              if (!email) {
                const address = String(form.get('address')).trim()
                await recovery(address)
                setEmail(address)
                setMessage('If this address is registered, check your inbox for a one-time code.')
              } else {
                await recovery(email, String(form.get('code')).trim(), String(form.get('password')))
                setMessage('Password changed. Sign in with your new password.')
                setDone(true)
              }
            } catch {
              setMessage(
                email ? 'Check the code or request a fresh one.' : 'Could not send a code. Try again later.',
              )
            } finally {
              setBusy(false)
            }
          }}
        >
          {email ? (
            <>
              <p>{email}</p>
              <label>
                One-time code
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6,10}"
                  required
                />
              </label>
              <label>
                New password
                <input name="password" autoComplete="new-password" type="password" minLength={12} required />
              </label>
            </>
          ) : (
            <label>
              Email address
              <input name="address" type="email" autoComplete="email" required />
            </label>
          )}
          <button className="primary" disabled={busy}>
            {email ? 'Change password' : 'Send code'}
          </button>
        </form>
      )}
      <p role="status">{message}</p>
      <button className="link" disabled={busy} onClick={back}>
        Return to sign-in
      </button>
    </section>
  )
}

export function Accounts({ cloud, local }: { cloud: Cloud; local: Book }) {
  const { products, notice } = useApp()
  const { value, busy, login, error, run } = cloud
  const [register, toggle] = useState(false),
    [code, enter] = useState(''),
    [give, pick] = useState(''),
    [take, want] = useState('')
  const [peer, select] = useState('')
  const [forgot, setForgot] = useState(false)
  if (!value && forgot && canRegister) return <Recover back={() => setForgot(false)} />
  if (!value)
    return (
      <section className="members">
        <div className="memberTitle">
          <Users size={22} />
          <h2>{register ? 'Join Comps' : 'Collector sign-in'}</h2>
        </div>
        <p>
          Your local collection stays separate. Sign in to sync your private library and share selected
          binders.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            void login(String(f.get('email')).trim(), String(f.get('password')), register)
          }}
        >
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              required
              minLength={register ? 12 : 1}
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'Connecting…' : register ? 'Create account' : 'Sign in'}
          </button>
        </form>
        {canRegister && !register && (
          <p>
            <button className="link" onClick={() => setForgot(true)}>
              Forgot password?
            </button>
          </p>
        )}
        {canRegister ? (
          <button className="link" onClick={() => toggle(!register)}>
            {register ? 'Already a member?' : 'Create an account'}
          </button>
        ) : (
          <p>New registrations are paused while email verification is set up.</p>
        )}
        <p role="status">{error}</p>
      </section>
    )
  const { snap, session, conflict, pending } = value
  const { book, shared, friends, trades } = snap
  const chosen = friends.find((f) => f.code === peer && f.status === 'friends')
  const mine = book.lots.filter((l) => shared.includes(l.binder))
  const disabled = !!(busy || pending || conflict)
  const price = (c: Card) => quote(products.get(c.product), { ...c, count: 1, added: 0 })
  const label = (c: Card) =>
    [
      products.get(c.product)?.name || 'Unknown card',
      products.get(c.product)?.number,
      finish(c.variant),
      c.grade || c.condition,
      money(price(c)),
    ]
      .filter(Boolean)
      .join(' · ')
  const row = (c: Card) => {
    const p = products.get(c.product)
    return (
      <div className="swapCard">
        {p && <Photo p={p} />}
        <span>
          {label(c)}
          <small>
            {p?.set} · {c.binder}
          </small>
        </span>
      </div>
    )
  }
  const outgoing = mine.find((l) => l.id === give),
    incoming = chosen?.cards.find((l) => l.id === take)
  const diff =
    outgoing && incoming && price(incoming) != null && price(outgoing) != null
      ? price(incoming)! - price(outgoing)!
      : null
  return (
    <section className="members">
      <div className="memberTitle">
        <h2>My account</h2>
        <button className="plain" title="Sync now" disabled={busy} onClick={() => void run()}>
          <RefreshCw size={18} />
        </button>
      </div>
      <p>
        {session.user.email} ·{' '}
        {conflict ? 'Review changes' : pending ? 'Pending sync' : busy ? 'Syncing…' : 'Connected'}
      </p>
      {error && <p role="alert">{error}</p>}
      {error && pending && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void login(session.user.email, String(new FormData(e.currentTarget).get('password')))
          }}
        >
          <label>
            Refresh sign-in
            <input required type="password" name="password" autoComplete="current-password" />
          </label>
          <button disabled={busy} className="secondary">
            Reconnect
          </button>
        </form>
      )}
      {conflict && (
        <div className="exchange">
          <h3>Two copies changed</h3>
          <p>
            This tab has {book.lots.length} entries. The online copy has {conflict.book.lots.length}. Save
            both copies before choosing.
          </p>
          {[book, conflict.book].map((b, i) => (
            <div key={i} className="actions">
              <button
                className="secondary"
                onClick={() => download(i ? 'online.json' : 'tab.json', JSON.stringify(b))}
              >
                Back up {i ? 'online' : 'tab'}
              </button>
              <button
                className="link"
                onClick={() => {
                  if (confirm('Replace the other copy? This also replaces sales and targets.'))
                    cloud.resolve(!i)
                }}
              >
                Keep {i ? 'online' : 'tab'}
              </button>
            </div>
          ))}
        </div>
      )}
      {snap.rev === 0 && !!(local.lots.length || local.sales.length || Object.keys(local.watch).length) && (
        <button
          className="secondary"
          disabled={disabled}
          onClick={() => {
            if (
              confirm(
                'Copy ' +
                  local.lots.length +
                  ' local entries, ' +
                  local.sales.length +
                  ' sales and ' +
                  Object.keys(local.watch).length +
                  ' targets into this empty account? The local copy stays here.',
              )
            )
              cloud.queue(local)
          }}
        >
          Copy local library
        </button>
      )}
      <div className="codeSlip">
        <small>YOUR FRIEND CODE</small>
        <button
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(snap.code)
              notice('Code copied')
            } catch {
              notice('Select the code to copy it')
            }
          }}
        >
          {snap.code} <Copy size={16} />
        </button>
      </div>
      <form
        className="friendForm"
        onSubmit={(e) => {
          e.preventDefault()
          void run('request', { code })
          enter('')
        }}
      >
        <input
          aria-label="Friend code"
          value={code}
          placeholder="Friend code"
          maxLength={12}
          onChange={(e) => enter(e.target.value.trim().toUpperCase())}
        />
        <button disabled={disabled || code.length !== 12} className="primary">
          Add friend
        </button>
      </form>
      <h3>Shared binders</h3>
      <p>All approved friends see these cards, finishes and conditions. Costs and sales stay private.</p>
      {[...new Set([...book.lots.map((l) => l.binder), ...shared])].map((name) => (
        <label className="shareBox" key={name}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={shared.includes(name)}
            onChange={(e) =>
              void run('share', {
                binders: e.target.checked ? [...shared, name] : shared.filter((n) => n !== name),
              })
            }
          />
          {name}
        </label>
      ))}
      {!book.lots.length && <p>Add a card to start a binder.</p>}
      {friends.map((f) => (
        <div className="exchange" key={f.code}>
          <strong>{f.code}</strong>
          <div className="actions">
            {f.status === 'received' ? (
              <button
                className="primary"
                disabled={disabled}
                onClick={() => void run('approve', { code: f.code })}
              >
                Accept friend
              </button>
            ) : f.status === 'sent' ? (
              'Request sent'
            ) : (
              <button
                className="secondary"
                onClick={() => {
                  select(peer === f.code ? '' : f.code)
                  want('')
                  pick('')
                }}
              >
                {peer === f.code ? 'Close binder' : 'Browse ' + f.cards.length + ' entries'}
              </button>
            )}
            <button
              disabled={disabled}
              className="link"
              onClick={() => {
                if (confirm('End this connection and cancel pending offers?'))
                  void run('remove', { code: f.code })
              }}
            >
              Remove
            </button>
          </div>
          {chosen === f && (
            <>
              <p>Choose one copy from each side.</p>
              {f.cards.map((c) => (
                <button
                  className="pickSwap"
                  aria-pressed={take === c.id}
                  key={c.id}
                  onClick={() => want(c.id)}
                >
                  {row(c)}
                </button>
              ))}
              <select aria-label="Offer a card" value={give} onChange={(e) => pick(e.target.value)}>
                <option value="">Your shared cards</option>
                {mine.map((c) => (
                  <option key={c.id} value={c.id}>
                    {label(c)} · {c.binder}
                  </option>
                ))}
              </select>
              {diff !== null && (
                <p>
                  {diff === 0
                    ? 'Even trade'
                    : money(Math.abs(diff)) + (diff > 0 ? ' more coming in' : ' more going out')}
                </p>
              )}
              <button
                disabled={disabled || !incoming || !outgoing}
                className="primary"
                onClick={() => {
                  void run('propose', { code: f.code, give, take, op: crypto.randomUUID() })
                  want('')
                }}
              >
                Send offer
              </button>
            </>
          )}
        </div>
      ))}
      {trades.length > 0 && <h3>Trade desk</h3>}
      {trades.map((t) => (
        <div className="exchange" key={t.id}>
          <strong>
            {t.code} · {t.stage}
          </strong>
          <small>You give</small>
          {row(t.outgoing ? t.give : t.take)}
          <small>You receive</small>
          {row(t.outgoing ? t.take : t.give)}
          <div className="actions">
            {t.stage === 'proposed' && !t.outgoing && (
              <button
                className="primary"
                disabled={disabled}
                onClick={() => void run('accept', { id: t.id })}
              >
                Accept
              </button>
            )}
            {t.stage === 'accepted' &&
              (t.confirmed ? (
                'Waiting for friend'
              ) : (
                <button
                  className="primary"
                  disabled={disabled}
                  onClick={() => {
                    if (
                      confirm(
                        'Have you exchanged these cards in person? Both collections update once you both confirm.',
                      )
                    )
                      void run('confirm', { id: t.id })
                  }}
                >
                  <ArrowLeftRight size={16} /> Confirm exchange
                </button>
              ))}
            {['accepted', 'proposed'].includes(t.stage) && (
              <button className="link" disabled={disabled} onClick={() => void run('cancel', { id: t.id })}>
                {t.outgoing ? 'Cancel' : 'Decline'}
              </button>
            )}
          </div>
        </div>
      ))}
      <button className="secondary" disabled={disabled} onClick={cloud.logout}>
        Sign out
      </button>
    </section>
  )
}
