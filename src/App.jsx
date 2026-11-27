import { useEffect, useRef, useState } from 'react'
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth'
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore'
import { ArrowDown, ArrowUpRight, Check, CheckCheck, Hash, LoaderCircle, MessageCircle, Send, ShieldCheck, Sparkles, Wifi, WifiOff } from 'lucide-react'
import { auth, db, isFirebaseConfigured } from './firebase'

const roomRef = () => doc(db, 'rooms', 'lounge')
const messagesRef = () => collection(db, 'rooms', 'lounge', 'messages')
const initials = (name = '?') => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const palette = ['#e9e3ff', '#ffe8dc', '#d9f3eb', '#e2eaff', '#fff0c9', '#fbe0eb']
const avatarColor = uid => palette[(uid || '').split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length]
const formatTime = value => value?.toDate ? value.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'now'

export default function App() {
  const [name, setName] = useState(() => localStorage.getItem('chatter-name') || '')
  const [draftName, setDraftName] = useState(() => localStorage.getItem('chatter-name') || '')
  const [user, setUser] = useState(null)
  const [messages, setMessages] = useState([])
  const [room, setRoom] = useState(null)
  const [draft, setDraft] = useState('')
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [showLatest, setShowLatest] = useState(false)
  const bottomRef = useRef(null)
  const scrollRef = useRef(null)

  useEffect(() => {
    if (!isFirebaseConfigured) return
    return onAuthStateChanged(auth, current => {
      setUser(current)
      if (!current) signInAnonymously(auth).catch(cause => setError(`Firebase sign-in failed: ${cause.message}`))
    })
  }, [])

  useEffect(() => {
    if (!user) return
    const unsubscribeRoom = onSnapshot(roomRef(), snapshot => {
      setRoom(snapshot.exists() ? snapshot.data() : null)
      setConnected(true)
      setError('')
    }, cause => { setConnected(false); setError(`Could not connect to the chat: ${cause.message}`) })
    const q = query(messagesRef(), orderBy('createdAt', 'desc'), limit(100))
    const unsubscribeMessages = onSnapshot(q, snapshot => {
      setMessages(snapshot.docs.map(item => ({ id: item.id, ...item.data() })).reverse())
      setConnected(true)
      setError('')
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))
    }, cause => { setConnected(false); setError(`Could not load messages: ${cause.message}`) })
    return () => { unsubscribeRoom(); unsubscribeMessages() }
  }, [user])

  function joinChat(event) {
    event.preventDefault()
    const cleanName = draftName.trim().slice(0, 24)
    if (!cleanName) return
    localStorage.setItem('chatter-name', cleanName)
    setName(cleanName)
  }

  async function sendMessage(event) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || !user || sending) return
    setSending(true)
    setError('')
    try {
      await addDoc(messagesRef(), {
        text: text.slice(0, 1000),
        uid: user.uid,
        displayName: name,
        createdAt: serverTimestamp(),
      })
      setDraft('')
    } catch (cause) {
      setError(`Message was not sent: ${cause.message}`)
    } finally { setSending(false) }
  }

  function watchScroll() {
    const element = scrollRef.current
    if (element) setShowLatest(element.scrollHeight - element.scrollTop - element.clientHeight > 180)
  }

  if (!isFirebaseConfigured) return <SetupScreen />

  return <main className="app-shell">
    <section className="chat-window">
      <aside className="sidebar">
        <a className="brand" href="#home" aria-label="Chatterbox home"><span className="brand-mark"><MessageCircle size={20} fill="currentColor" /></span><span>chatter<span className="brand-light">box</span></span></a>
        <div className="workspace-label">YOUR WORKSPACE</div>
        <button className="room-link active"><span className="room-hash"><Hash size={17} /></span><span>Lounge</span><span className="room-live-dot" /></button>
        <div className="sidebar-card"><div className="sparkle"><Sparkles size={16} /></div><strong>Lounge activity</strong><p>{room?.messageCount || 0} messages so far{room?.lastMessage ? ` · latest from ${room.lastMessageBy || 'Guest'}: “${room.lastMessage}”` : ' · be the first to say hello'}</p><div className="decorative-dots"><i /><i /><i /><i /><i /></div></div>
        <div className="sidebar-bottom"><span className="firebase-mark"><span />FIREBASE POWERED</span><span className="version-tag">LIVE · 01</span></div>
      </aside>

      <section className="main-panel">
        <header className="topbar"><div className="room-heading"><div className="room-icon"><Hash size={19} /></div><div><h1>Lounge</h1><p>A space for everyone to connect</p></div></div><div className={`connection-pill ${connected ? 'online' : ''}`}><span className="connection-dot" />{connected ? 'Connected' : 'Connecting'}<Wifi size={14} /></div></header>

        <div className="welcome-banner"><div className="welcome-icon"><Sparkles size={18} /></div><div><strong>Welcome to the Lounge</strong><p>Say hello, share a thought, or just join the conversation.</p></div><div className="banner-decoration">✳</div></div>

        {!name ? <div className="join-state"><div className="join-illustration"><MessageCircle size={34} /><span>✦</span></div><h2>Pull up a seat.</h2><p>Choose a name so everyone knows who’s joining the conversation.</p><form onSubmit={joinChat} className="join-form"><input value={draftName} onChange={event => setDraftName(event.target.value)} maxLength={24} placeholder="Your name" aria-label="Your name" autoFocus /><button type="submit">Join the chat <ArrowUpRight size={16} /></button></form>{error && <div className="error-notice" role="alert">{error}</div>}<div className="privacy-note"><ShieldCheck size={14} /> No password needed · Your name stays on this device</div></div> : <>
          <div className="message-area" ref={scrollRef} onScroll={watchScroll}>
            <div className="history-note"><span />{messages.length ? 'YOU’RE ALL CAUGHT UP' : 'A FRESH START'}<span /></div>
            {!messages.length ? <div className="empty-chat"><div className="empty-icon"><MessageCircle size={24} /></div><strong>It’s quiet in here…</strong><p>Be the first to say something. The conversation starts with you.</p></div> : <div className="message-list">{messages.map((message, index) => {
              const own = message.uid === user?.uid
              const previous = messages[index - 1]
              const grouped = previous?.uid === message.uid && previous?.createdAt?.toDate && message.createdAt?.toDate && message.createdAt.toDate() - previous.createdAt.toDate() < 5 * 60 * 1000
              return <article className={`message-row ${own ? 'own' : ''} ${grouped ? 'grouped' : ''}`} key={message.id}>
                {!grouped ? <div className="avatar" style={{ background: avatarColor(message.uid) }}>{initials(message.displayName)}</div> : <div className="avatar-spacer" />}
                <div className="message-content">{!grouped && <div className="message-meta"><strong>{message.displayName || 'Guest'}</strong>{own && <span className="you-tag">YOU</span>}<time>{formatTime(message.createdAt)}</time></div>}<div className="bubble">{message.text}</div></div>
              </article>
            })}</div>}
            {error && <div className="error-notice" role="alert">{error}</div>}
            <div ref={bottomRef} />
          </div>
          {showLatest && <button className="latest-button" onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}><ArrowDown size={15} /> New messages</button>}
          <div className="composer-wrap"><form className="composer" onSubmit={sendMessage}><textarea value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(event) } }} placeholder={`Message #lounge as ${name}`} maxLength={1000} rows={1} aria-label="Write a message" /><div className="composer-footer"><span className="composer-hint">Enter to send <span>·</span> Shift + Enter for a new line</span><div className="composer-actions"><span className="char-count">{draft.length > 0 ? `${draft.length}/1000` : '∞'}</span><button className="send-button" type="submit" disabled={!draft.trim() || sending} aria-label="Send message">{sending ? <LoaderCircle className="spin" size={17} /> : <Send size={16} />}</button></div></div></form><div className="logged-in"><span className="user-status-dot" />You’re chatting as <strong>{name}</strong><button onClick={() => { localStorage.removeItem('chatter-name'); setName(''); setDraftName('') }}>Change</button></div></div>
        </>}
        <footer className="app-footer"><span>MADE FOR GOOD CONVERSATIONS</span><span className="footer-right">REAL TIME <span>·</span> REAL PEOPLE <span>·</span> REAL SIMPLE</span></footer>
      </section>
    </section>
    <div className="mobile-footer"><span className="firebase-mark"><span /> FIREBASE POWERED</span><span><CheckCheck size={13} /> Real-time chat</span></div>
  </main>
}

function SetupScreen() {
  return <main className="setup-shell"><section className="setup-card"><div className="setup-brand"><span className="brand-mark"><MessageCircle size={20} fill="currentColor" /></span> chatter<span className="brand-light">box</span></div><div className="setup-icon"><WifiOff size={23} /></div><p className="setup-eyebrow">ONE QUICK SETUP</p><h1>Connect your Firebase project</h1><p className="setup-description">The chat UI is ready. Add your Firebase web app keys so messages can sync live.</p><ol className="setup-steps"><li><span>1</span>Copy <code>.env.example</code> to <code>.env.local</code>.</li><li><span>2</span>Paste your Firebase Web App config values.</li><li><span>3</span>Enable Anonymous sign-in and create Firestore.</li></ol><div className="setup-command">npm run dev <span>→</span> ready to chat</div><a href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Open Firebase Console <ArrowUpRight size={15} /></a></section></main>
}
