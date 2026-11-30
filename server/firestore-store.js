const { EMPTY_DATA } = require('./db');
const { normalizeData } = require('./data');

const MAX_DOCUMENT_BYTES = 850 * 1024;
const STATE_COLLECTION = 'inventory_system';
const STATE_DOCUMENT = 'current';

class FirestoreStateStore {
  constructor(firestore) {
    this.reference = firestore.collection(STATE_COLLECTION).doc(STATE_DOCUMENT);
    this.firestore = firestore;
  }

  async initialize(legacyState) {
    const data = normalizeData(legacyState.data);
    await this.firestore.runTransaction(async function (transaction) {
      const current = await transaction.get(this.reference);
      if (!current.exists) {
        assertDocumentSize(legacyState.revision, data);
        transaction.create(this.reference, {
          revision: legacyState.revision,
          data: data,
          updatedAt: new Date().toISOString()
        });
      }
    }.bind(this));
  }

  async get() {
    const snapshot = await this.reference.get();
    if (!snapshot.exists) return { revision: 0, data: normalizeData(EMPTY_DATA) };
    const state = snapshot.data();
    if (!Number.isSafeInteger(state.revision) || state.revision < 0) {
      throw new Error('The Firestore inventory revision is invalid.');
    }
    return { revision: state.revision, data: normalizeData(state.data) };
  }

  async save(expectedRevision, data) {
    const updated = normalizeData(data);
    assertDocumentSize(expectedRevision + 1, updated);
    return this.firestore.runTransaction(async function (transaction) {
      const snapshot = await transaction.get(this.reference);
      const currentRevision = snapshot.exists ? snapshot.data().revision : 0;
      if (currentRevision !== expectedRevision) return false;
      transaction.set(this.reference, {
        revision: expectedRevision + 1,
        data: updated,
        updatedAt: new Date().toISOString()
      });
      return true;
    }.bind(this));
  }
}

function assertDocumentSize(revision, data) {
  const bytes = Buffer.byteLength(JSON.stringify({
    revision: revision,
    data: data,
    updatedAt: new Date().toISOString()
  }), 'utf8');
  if (bytes > MAX_DOCUMENT_BYTES) {
    const error = new Error('Inventory data exceeds Firestore’s document size limit. Split or archive older records before saving.');
    error.status = 413;
    throw error;
  }
}

module.exports = { FirestoreStateStore, MAX_DOCUMENT_BYTES };
