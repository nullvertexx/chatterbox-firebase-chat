import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth'
import {
  addDoc, collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy,
  query, runTransaction, serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore'
import {
  ArrowDown, ArrowUpRight, Camera, Check, Dice5, Gamepad2, Hash, ImagePlus, Lightbulb,
  LoaderCircle, LockKeyhole, LogOut, MessageCircle, MessagesSquare, Send,
  ShieldCheck, Sparkles, Trash2, Wifi, WifiOff, X,
} from 'lucide-react'
import { auth, db, isFirebaseConfigured } from './firebase'

const roomPath = 'rooms/lounge'
const roomRef = () => doc(db, roomPath)
const messagesRef = () => collection(db, roomPath, 'messages')
const membersRef = () => collection(db, roomPath, 'members')
const memberRef = key => doc(db, roomPath, 'members', key)
const leaseMs = 2 * 60 * 1000
const normalizeName = value => value.trim().replace(/\s+/g, ' ').replaceAll('/', '-')
const initials = (name = '?') => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const colors = ['#fff1a8', '#d9ecff', '#d6f2df', '#ffe1d5', '#eadfff', '#ffe1eb']
const avatarColor = uid => colors[(uid || '').split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % colors.length]
const formatTime = value => value?.toDate ? value.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'now'
const conversationPrompts = [
  'What is one small thing that made you smile today?',
  'If you could learn any skill instantly, what would you choose?',
  'What song always improves your mood?',
  'Would you rather explore the ocean or outer space?',
  'What is your favorite comfort food?',
]

export default function App() {
  const [name, setName] = useState(() => localStorage.getItem('chatter-name') || '')
  const [draftName, setDraftName] = useState(() => localStorage.getItem('chatter-name') || '')
  const [user, setUser] = useState(null)
  const [messages, setMessages] = useState([])
  const [members, setMembers] = useState({})
  const [room, setRoom] = useState(null)
  const [draft, setDraft] = useState('')
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [showLatest, setShowLatest] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [profilePhoto, setProfilePhoto] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const bottomRef = useRef(null)
  const scrollRef = useRef(null)
  const composerRef = useRef(null)
  const claimRef = useRef('')

  useEffect(() => {
    if (!isFirebaseConfigured) return undefined
    return onAuthStateChanged(auth, current => {
      setUser(current)
      if (!current) signInAnonymously(auth).catch(cause => setError(`Firebase sign-in failed: ${cause.message}`))
    })
  }, [])

  useEffect(() => {
    if (!user) return undefined
    const unsubRoom = onSnapshot(roomRef(), snapshot => {
      setRoom(snapshot.exists() ? snapshot.data() : null)
      setConnected(true)
      setError('')
    }, cause => { setConnected(false); setError(`Could not connect to chat: ${cause.message}`) })
    const unsubMessages = onSnapshot(query(messagesRef(), orderBy('createdAt', 'desc'), limit(150)), snapshot => {
      setMessages(snapshot.docs.map(item => ({ id: item.id, ...item.data() })).reverse())
      setConnected(true)
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))
    }, cause => { setConnected(false); setError(`Could not load messages: ${cause.message}`) })
    const unsubMembers = onSnapshot(membersRef(), snapshot => {
      const next = {}
      snapshot.docs.forEach(item => { next[item.id] = item.data() })
      setMembers(next)
    }, cause => setError(`Could not load profiles: ${cause.message}`))
    return () => { unsubRoom(); unsubMessages(); unsubMembers() }
  }, [user])

  const claimName = useCallback(async (rawName, photo = '') => {
    if (!user) throw new Error('Connecting to Firebase. Please try again in a moment.')
    const key = normalizeName(rawName).slice(0, 24)
    const cleanName = key
    if (!cleanName || !key) throw new Error('Enter a name first.')
    setClaiming(true)
    try {
      await runTransaction(db, async transaction => {
        const ref = memberRef(key)
        const snapshot = await transaction.get(ref)
        const current = snapshot.exists() ? snapshot.data() : null
        const expiry = current?.expiresAt?.toMillis?.() || 0
        if (current && current.uid !== user.uid && expiry > Date.now()) {
          throw new Error('That name is being used right now. Please choose another name.')
        }
        transaction.set(ref, {
          uid: user.uid,
          nameKey: key,
          displayName: cleanName,
          avatarData: photo || current?.avatarData || '',
          expiresAt: Timestamp.fromMillis(Date.now() + leaseMs),
          updatedAt: serverTimestamp(),
        })
      })
      const previousKey = claimRef.current
      claimRef.current = key
      if (previousKey && previousKey !== key) {
        const previous = await getDoc(memberRef(previousKey))
        if (previous.exists() && previous.data().uid === user.uid) await deleteDoc(memberRef(previousKey))
      }
      setName(cleanName)
      setDraftName(cleanName)
      localStorage.setItem('chatter-name', cleanName)
      setError('')
      return key
    } finally { setClaiming(false) }
  }, [user])

  // Restore the saved name after anonymous auth initializes; its reservation is refreshed.
  useEffect(() => {
    if (!user || !name || claimRef.current) return
    claimName(name).catch(cause => {
      localStorage.removeItem('chatter-name')
      setName('')
      setDraftName('')
      setError(cause.message)
    })
  }, [user, name, claimName])

  // A short renewable lease prevents two different accounts using one display name.
  useEffect(() => {
    if (!user || !name || !claimRef.current) return undefined
    const refresh = async () => {
      const key = claimRef.current
      try {
        await runTransaction(db, async transaction => {
          const ref = memberRef(key)
          const snapshot = await transaction.get(ref)
          if (!snapshot.exists() || snapshot.data().uid !== user.uid) throw new Error('Your name reservation was lost. Please join again.')
          transaction.update(ref, { expiresAt: Timestamp.fromMillis(Date.now() + leaseMs), updatedAt: serverTimestamp() })
        })
      } catch (cause) { setError(cause.message) }
    }
    const timer = window.setInterval(refresh, 45_000)
    return () => window.clearInterval(timer)
  }, [user, name])

  async function joinChat(event) {
    event.preventDefault()
    try { await claimName(draftName) } catch (cause) { setError(cause.message) }
  }

  async function sendMessage(event) {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || !user || !name || !claimRef.current || sending) return
    setSending(true)
    setError('')
    try {
      await addDoc(messagesRef(), {
        text: text.slice(0, 1000), uid: user.uid, displayName: name,
        nameKey: claimRef.current, createdAt: serverTimestamp(),
      })
      setDraft('')
    } catch (cause) { setError(`Message was not sent: ${cause.message}`) }
    finally { setSending(false) }
  }

  async function readPhoto(file) {
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return }
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)
    image.onload = () => {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 256 / Math.max(image.width, image.height))
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      setProfilePhoto(canvas.toDataURL('image/jpeg', 0.72))
      URL.revokeObjectURL(objectUrl)
    }
    image.onerror = () => { setError('That image could not be opened.'); URL.revokeObjectURL(objectUrl) }
    image.src = objectUrl
  }

  async function saveProfile(event) {
    event.preventDefault()
    setSavingProfile(true)
    try {
      await claimName(profileName, profilePhoto)
      setProfileOpen(false)
    } catch (cause) { setError(cause.message) }
    finally { setSavingProfile(false) }
  }

  async function clearMyMessages() {
    const own = messages.filter(message => message.uid === user?.uid)
    if (!own.length) { setError('You have no messages to clear.'); return }
    if (!window.confirm(`Delete your ${own.length} message${own.length === 1 ? '' : 's'} for everyone? Other people’s messages will stay.`)) return
    try {
      for (let i = 0; i < own.length; i += 450) {
        const batch = writeBatch(db)
        own.slice(i, i + 450).forEach(message => batch.delete(doc(db, roomPath, 'messages', message.id)))
        await batch.commit()
      }
      setError('Your messages were cleared.')
    } catch (cause) { setError(`Could not clear your messages: ${cause.message}`) }
  }

  async function leaveChat() {
    const key = claimRef.current
    claimRef.current = ''
    if (key && user) {
      try {
        const ref = memberRef(key)
        await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(ref)
          if (snapshot.exists() && snapshot.data().uid === user.uid) transaction.delete(ref)
        })
      } catch (cause) { setError(`Left chat, but the name reservation will expire shortly: ${cause.message}`) }
    }
    localStorage.removeItem('chatter-name')
    setName('')
    setDraftName('')
  }

  function watchScroll() {
    const element = scrollRef.current
    if (element) setShowLatest(element.scrollHeight - element.scrollTop - element.clientHeight > 180)
  }

  function addConversationPrompt() {
    const options = conversationPrompts.filter(prompt => prompt !== draft)
    setDraft(options[Math.floor(Math.random() * options.length)])
    requestAnimationFrame(() => composerRef.current?.focus())
  }

  if (!isFirebaseConfigured) return <SetupScreen />

  return <main className="app-shell">
    <section className="chat-window">
      <aside className="sidebar">
        <a className="brand" href="#home" aria-label="Chatterbox home"><span className="brand-mark"><MessageCircle size={20} fill="currentColor" /></span><span>chatter<span className="brand-light">box</span></span></a>
        <div className="workspace-label">YOUR WORKSPACE</div>
        <button className="room-link active"><span className="room-hash"><Hash size={17} /></span><span>Lounge</span><span className="room-live-dot" /></button>
        <div className="sidebar-section-label">MORE TO EXPLORE</div>
        <div className="feature-link" aria-disabled="true" title="Private chats are coming after secure private-room access is ready"><LockKeyhole size={16} /><span>Private chats</span><small>SOON</small></div>
        <div className="feature-link" aria-disabled="true" title="Group rooms are coming after secure group membership is ready"><MessagesSquare size={16} /><span>Group rooms</span><small>SOON</small></div>
        <div className="feature-link" aria-disabled="true" title="Mini games are planned for a future update"><Gamepad2 size={16} /><span>Mini games</span><small>SOON</small></div>
        <button className="feature-link activity-link" onClick={addConversationPrompt}><Dice5 size={16} /><span>Fun starters</span><small>TRY</small></button>
        <div className="sidebar-card"><div className="sparkle"><Sparkles size={16} /></div><strong>Lounge activity</strong><p>{messages.length} recent messages{messages.at(-1) ? ` · latest from ${messages.at(-1).displayName || 'Guest'}: “${messages.at(-1).text}”` : ' · be the first to say hello'}</p><button className="prompt-button" onClick={addConversationPrompt}><Lightbulb size={14} /> Pick a conversation starter</button><div className="decorative-dots"><i /><i /><i /><i /><i /></div></div>
        <div className="sidebar-bottom"><span className="firebase-mark"><span />FIREBASE POWERED</span><span className="version-tag">LIVE · {Object.keys(members).length.toString().padStart(2, '0')}</span></div>
      </aside>

      <section className="main-panel">
        <header className="topbar"><div className="room-heading"><div className="room-icon"><Hash size={19} /></div><div><h1>Lounge</h1><p>A space for everyone to connect</p></div></div><div className={`connection-pill ${connected ? 'online' : ''}`}><span className="connection-dot" />{connected ? 'Connected' : 'Connecting'}<Wifi size={14} /></div></header>
        {!name ? <div className="join-state"><div className="join-illustration"><MessageCircle size={34} /><span>✦</span></div><h2>Pull up a seat.</h2><p>Choose a name so everyone knows who’s joining the conversation.</p><form onSubmit={joinChat} className="join-form"><input value={draftName} onChange={event => setDraftName(event.target.value)} maxLength={24} placeholder="Your name" aria-label="Your name" autoFocus /><button type="submit" disabled={claiming || !user}>{claiming ? <LoaderCircle className="spin" size={16} /> : <>Join the chat <ArrowUpRight size={16} /></>}</button></form>{error && <div className="error-notice" role="alert">{error}</div>}<div className="privacy-note"><ShieldCheck size={14} /> No password needed · name reserved while you’re active</div></div> : <>
          <div className="message-area" ref={scrollRef} onScroll={watchScroll}>
            <div className="history-note"><span />{messages.length ? 'YOU’RE ALL CAUGHT UP' : 'A FRESH START'}<span /></div>
            {!messages.length ? <div className="empty-chat"><div className="empty-icon"><MessageCircle size={24} /></div><strong>It’s quiet in here…</strong><p>Write a message below to start the conversation.</p></div> : <div className="message-list">{messages.map((message, index) => {
              const own = message.uid === user?.uid
              const previous = messages[index - 1]
              const grouped = previous?.uid === message.uid && previous?.createdAt?.toDate && message.createdAt?.toDate && message.createdAt.toDate() - previous.createdAt.toDate() < 5 * 60 * 1000
              const photo = members[message.nameKey]?.avatarData
              return <article className={`message-row ${own ? 'own' : ''} ${grouped ? 'grouped' : ''}`} key={message.id}>
                {!grouped ? <div className="avatar" style={{ background: photo ? 'transparent' : avatarColor(message.uid) }}>{photo ? <img src={photo} alt="" /> : initials(message.displayName)}</div> : <div className="avatar-spacer" />}
                <div className="message-content">{!grouped && <div className="message-meta"><strong>{message.displayName || 'Guest'}</strong>{own && <span className="you-tag">YOU</span>}<time>{formatTime(message.createdAt)}</time></div>}<div className="bubble">{message.text}</div></div>
              </article>
            })}</div>}
            {error && <div className="error-notice" role="status">{error}</div>}
            <div ref={bottomRef} />
          </div>
          {showLatest && <button className="latest-button" onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}><ArrowDown size={15} /> New messages</button>}
          <div className="composer-wrap"><form className="composer" onSubmit={sendMessage}><textarea ref={composerRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(event) } }} placeholder={`Write a message to the Lounge, ${name}…`} maxLength={1000} rows={1} aria-label="Write a message" /><div className="composer-footer"><span className="composer-hint">Enter to send <span>·</span> Shift + Enter for a new line</span><button className="prompt-inline" type="button" onClick={addConversationPrompt}><Lightbulb size={13} /> Get a fun prompt</button><div className="composer-actions"><span className="char-count">{draft.length ? `${draft.length}/1000` : '∞'}</span><button className="send-button" type="submit" disabled={!draft.trim() || sending || !claimRef.current} aria-label="Send message" title="Send message">{sending ? <LoaderCircle className="spin" size={17} /> : <Send size={16} />}</button></div></div></form>
            <div className="logged-in"><span className="user-status-dot" />You’re chatting as <strong>{name}</strong><button onClick={() => { setProfileName(name); setProfilePhoto(members[claimRef.current]?.avatarData || ''); setProfileOpen(true) }}><Camera size={12} /> Edit profile</button><button className="clear-button" onClick={clearMyMessages}><Trash2 size={12} /> Clear my messages</button><button className="leave-button" onClick={leaveChat} title="Leave chat" aria-label="Leave chat"><LogOut size={13} /></button></div>
          </div>
        </>}
        <footer className="app-footer"><span>MADE FOR GOOD CONVERSATIONS</span><span className="footer-right">REAL TIME <span>·</span> REAL PEOPLE <span>·</span> REAL SIMPLE</span></footer>
      </section>
    </section>
    <div className="mobile-footer"><span className="firebase-mark"><span /> FIREBASE POWERED</span><span>REAL-TIME CHAT</span></div>
    {profileOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setProfileOpen(false) }}><section className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-title"><button className="modal-close" onClick={() => setProfileOpen(false)} aria-label="Close"><X size={18} /></button><div className="dialog-eyebrow">YOUR CHAT PROFILE</div><h2 id="profile-title">Make it yours</h2><form onSubmit={saveProfile}><label className="photo-picker"><span className="photo-preview">{profilePhoto ? <img src={profilePhoto} alt="Profile preview" /> : <span>{initials(profileName || name)}</span>}<i><ImagePlus size={15} /></i></span><span><strong>Profile photo</strong><small>Choose a picture from your device</small></span><input type="file" accept="image/*" onChange={event => readPhoto(event.target.files?.[0])} /></label><label className="profile-label">Display name<input value={profileName} maxLength={24} onChange={event => setProfileName(event.target.value)} required /></label><div className="profile-note"><ShieldCheck size={14} /> Image is resized before it’s saved.</div>{error && <div className="error-notice" role="alert">{error}</div>}<div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => setProfileOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={savingProfile || !profileName.trim()}>{savingProfile ? <LoaderCircle className="spin" size={16} /> : <><Check size={16} /> Save changes</>}</button></div></form></section></div>}
  </main>
}

function SetupScreen() {
  return <main className="setup-shell"><section className="setup-card"><div className="setup-brand"><span className="brand-mark"><MessageCircle size={20} fill="currentColor" /></span> chatter<span className="brand-light">box</span></div><div className="setup-icon"><WifiOff size={23} /></div><p className="setup-eyebrow">ONE QUICK SETUP</p><h1>Connect your Firebase project</h1><p className="setup-description">The chat UI is ready. Add your Firebase web app keys so messages can sync live.</p><ol className="setup-steps"><li><span>1</span>Copy <code>.env.example</code> to <code>.env.local</code>.</li><li><span>2</span>Paste your Firebase Web App config values.</li><li><span>3</span>Enable Anonymous sign-in and create Firestore.</li></ol><div className="setup-command">npm run dev <span>→</span> ready to chat</div><a href="https://console.firebase.google.com/" target="_blank" rel="noreferrer">Open Firebase Console <ArrowUpRight size={15} /></a></section></main>
}
