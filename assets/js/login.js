const loginForm = document.getElementById('login-form');
const loginMessage = document.getElementById('login-message');
const loginButton = document.getElementById('login-submit');

async function importLegacyRecords() {
  const dataResponse = await fetch('/api/data', { cache: 'no-store' });
  if (!dataResponse.ok) throw new Error('Could not check the shared inventory database.');
  const state = await dataResponse.json();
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
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Existing records could not be imported.');
  localStorage.removeItem('katesGadgetsInventory');
  localStorage.removeItem('katesGadgetsInventoryDemo');
}

loginForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  loginMessage.className = 'form-message';
  loginMessage.textContent = '';
  loginButton.disabled = true;
  const credentials = {
    username: document.getElementById('login-username').value.trim(),
    password: document.getElementById('login-password').value
  };
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not sign in.');
    if (result.user.role === 'admin') await importLegacyRecords();
    window.location.replace('/');
  } catch (error) {
    loginMessage.textContent = error.message || 'Could not sign in. Try again.';
    loginButton.disabled = false;
  } finally {
    document.getElementById('login-password').value = '';
  }
});
