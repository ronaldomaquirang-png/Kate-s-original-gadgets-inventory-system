const { applicationDefault, getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'kate-999ff';
const FIRESTORE_DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || 'default';

function initializeFirebase() {
  const app = getApps().find(function (existing) { return existing.name === 'kates-inventory'; }) ||
    initializeApp({
      credential: applicationDefault(),
      projectId: PROJECT_ID
    }, 'kates-inventory');
  return {
    auth: getAuth(app),
    firestore: getFirestore(app, FIRESTORE_DATABASE_ID)
  };
}

module.exports = { initializeFirebase, PROJECT_ID, FIRESTORE_DATABASE_ID };
