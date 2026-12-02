import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

const auth = getAuth(initializeApp(firebaseConfig));
const loginForm = document.getElementById('login-form');
const loginMessage = document.getElementById('login-message');
const loginButton = document.getElementById('login-submit');

async function readJsonResponse(response, action) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(action + ' returned an invalid response (HTTP ' + response.status +
      '). Make sure you are using the application server URL. If this continues, contact your administrator.');
  }
}

async function importLegacyRecords() {
  const dataResponse = await fetch('/api/data', { cache: 'no-store' });
  if (!dataResponse.ok) throw new Error('Could not check the shared inventory database.');
  const state = await readJsonResponse(dataResponse, 'The inventory service');
  if (!state.isEmpty) return;

  const savedText = localStorage.getItem('katesGadgetsInventory') ||
    localStorage.getItem('katesGadgetsInventoryDemo');
  if (!savedText) return;

  let savedData;
  try {
    savedData = JSON.parse(savedText);
  } catch {
    throw new Error('Your saved browser records could not be read. They have not been removed.');
  }
  const response = await fetch('/api/data/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: savedData })
  });
  const result = await readJsonResponse(response, 'The records import service');
  if (!response.ok) throw new Error(result.error || 'Existing records could not be imported.');
  localStorage.removeItem('katesGadgetsInventory');
  localStorage.removeItem('katesGadgetsInventoryDemo');
}

loginForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  loginMessage.className = 'form-message';
  loginMessage.textContent = '';
  loginButton.disabled = true;
  let serverSessionCreated = false;

  try {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const idToken = await credential.user.getIdToken();
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: idToken })
    });
    const result = await readJsonResponse(response, 'The sign-in service');
    if (!response.ok) throw new Error(result.error || 'Could not sign in.');
    serverSessionCreated = true;
    await signOut(auth);
    if (result.user.role === 'admin') await importLegacyRecords();
    window.location.replace('/');
  } catch (error) {
    if (serverSessionCreated) {
      try {
        const response = await fetch('/api/logout', { method: 'POST' });
        if (!response.ok) throw new Error('The server session could not be cleared.');
      } catch (logoutError) {
        console.error('Could not clear the server sign-in session.', logoutError);
      }
    }
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch (signOutError) {
        console.error('Could not clear the Firebase sign-in state.', signOutError);
      }
    }
    loginMessage.textContent = error.message || 'Could not sign in. Try again.';
    loginButton.disabled = false;
  } finally {
    document.getElementById('login-password').value = '';
  }
});
