const { initializeApp } = require('firebase-admin/app')
const { getFirestore, FieldValue } = require('firebase-admin/firestore')
const { onDocumentCreated } = require('firebase-functions/v2/firestore')
const { logger } = require('firebase-functions')

initializeApp()
const db = getFirestore()

// Every new chat message reaches this trusted server function. A transaction
// makes the summary update safe if Firestore delivers the same event again.
exports.updateLoungeSummary = onDocumentCreated(
  { document: 'rooms/{roomId}/messages/{messageId}', region: 'us-central1' },
  async event => {
    const { roomId, messageId } = event.params
    if (roomId !== 'lounge' || !event.data) return

    const messageRef = event.data.ref
    const roomRef = db.doc(`rooms/${roomId}`)
    const result = await db.runTransaction(async transaction => {
      const messageSnapshot = await transaction.get(messageRef)
      if (!messageSnapshot.exists || messageSnapshot.get('functionProcessed') === true) {
        return { processed: false }
      }

      const message = messageSnapshot.data()
      transaction.set(roomRef, {
        messageCount: FieldValue.increment(1),
        lastMessage: String(message.text || '').slice(0, 120),
        lastMessageBy: String(message.displayName || 'Guest').slice(0, 24),
        lastMessageAt: message.createdAt || FieldValue.serverTimestamp(),
      }, { merge: true })
      transaction.update(messageRef, { functionProcessed: true })
      return { processed: true }
    })

    if (result.processed) logger.info('Updated lounge summary', { messageId })
  },
)
