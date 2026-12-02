const userForm = document.getElementById('user-form');
const userMessage = document.getElementById('user-message');
const userBranchSelect = document.getElementById('user-branch');
let users = [];

function fillUserBranches() {
  const previous = userBranchSelect.value;
  userBranchSelect.innerHTML = '<option value="">Choose a branch</option>' + branches.map(function (branch) {
    return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
  }).join('');
  userBranchSelect.value = branches.includes(previous) ? previous : (branches[0] || '');
  userBranchSelect.disabled = branches.length === 0;
  document.getElementById('create-user-button').disabled = branches.length === 0 &&
    isBranchScopedRole(document.getElementById('user-role').value);
}

function renderUsers() {
  const body = document.getElementById('users-body');
  body.innerHTML = users.map(function (user) {
    const branch = isBranchScopedRole(user.role) ?
      '<select class="user-branch-select" data-user-id="' + escapeHtml(user.id) + '" aria-label="Assigned branch for ' +
      escapeHtml(user.email) + '">' + branches.map(function (name) {
        return '<option value="' + escapeHtml(name) + '"' + (name === user.branch ? ' selected' : '') +
          '>' + escapeHtml(name) + '</option>';
      }).join('') + '</select>' : '—';
    const status = user.disabled ? 'Disabled' : 'Active';
    return '<tr><td><strong>' + escapeHtml(user.displayName) + '</strong><small>' +
      escapeHtml(user.email) + (user.authLinked ? '' : ' - Not linked to Firebase') +
      '</small></td><td>' + (user.role === 'admin' ? 'Admin' :
        (user.role === 'branch_manager' ? 'Branch Manager' : 'Staff')) +
      '</td><td>' + branch + '</td><td><span class="status-pill ' +
      (user.disabled ? 'status-out' : 'status-ok') + '">' + status + '</span></td><td><span class="row-actions"><button class="action-button" type="button" data-user-action="toggle" data-user-id="' +
      escapeHtml(user.id) + '">' + (user.disabled ? 'Activate' : 'Disable') + '</button><button class="action-button action-delete" type="button" data-user-action="delete" data-user-id="' +
      escapeHtml(user.id) + '">Delete</button></span></td></tr>';
  }).join('');
  document.getElementById('users-table').hidden = users.length === 0;
  document.getElementById('users-empty').hidden = users.length > 0;
}

async function loadUsers() {
  const response = await fetch('/api/users?ts=' + Date.now(), { cache: 'no-store' });
  const result = await response.json();
  if (response.status === 401) {
    window.location.replace('/login.html');
    return;
  }
  if (!response.ok) throw new Error(result.error || 'Could not load user accounts.');
  users = result.users;
  renderUsers();
}

function showUserError(error) {
  userMessage.textContent = error.message || 'The account change could not be completed.';
  userMessage.className = 'form-message error';
}

document.getElementById('user-role').addEventListener('change', function () {
  const needsBranch = isBranchScopedRole(this.value);
  document.getElementById('user-branch-field').hidden = !needsBranch;
  userBranchSelect.required = needsBranch;
  fillUserBranches();
});

userForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  userMessage.textContent = '';
  userMessage.className = 'form-message';
  document.getElementById('create-user-button').disabled = true;
  const payload = {
    displayName: document.getElementById('user-display-name').value.trim(),
    email: document.getElementById('user-email').value.trim(),
    role: document.getElementById('user-role').value,
    branch: userBranchSelect.value,
    password: document.getElementById('user-password').value
  };
  try {
    const response = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not create the account.');
    userForm.reset();
    document.getElementById('user-role').value = 'staff';
    document.getElementById('user-branch-field').hidden = false;
    userBranchSelect.required = true;
    fillUserBranches();
    userMessage.textContent = 'Account created.';
    userMessage.classList.add('success');
    await loadUsers();
  } catch (error) {
    showUserError(error);
  } finally {
    document.getElementById('create-user-button').disabled =
      branches.length === 0 && isBranchScopedRole(document.getElementById('user-role').value);
    document.getElementById('user-password').value = '';
  }
});

document.getElementById('users-body').addEventListener('click', async function (event) {
  const button = event.target.closest('button[data-user-action]');
  if (!button) return;
  const user = users.find(function (item) { return item.id === button.dataset.userId; });
  if (!user) return;
  if (button.dataset.userAction === 'delete') {
    if (!confirm('Permanently delete ' + user.displayName + '? This account will no longer be able to sign in.')) return;
    button.disabled = true;
    try {
      const response = await fetch('/api/users/' + encodeURIComponent(user.id), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' }
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not delete this account.');
      users = users.filter(function (item) { return item.id !== user.id; });
      renderUsers();
      await loadUsers();
    } catch (error) {
      showUserError(error);
      button.disabled = false;
    }
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch('/api/users/' + encodeURIComponent(user.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled: !user.disabled, branch: user.branch })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not update this account.');
    await loadUsers();
  } catch (error) {
    showUserError(error);
    button.disabled = false;
  }
});

document.getElementById('users-body').addEventListener('change', async function (event) {
  const select = event.target.closest('select.user-branch-select');
  if (!select) return;
  const user = users.find(function (item) { return item.id === select.dataset.userId; });
  if (!user) return;
  select.disabled = true;
  try {
    const response = await fetch('/api/users/' + encodeURIComponent(user.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch: select.value, disabled: user.disabled })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not reassign this account.');
    await loadUsers();
  } catch (error) {
    showUserError(error);
    select.disabled = false;
    select.value = user.branch;
  }
});

document.getElementById('user-role').value = 'staff';
fillUserBranches();
loadUsers().catch(showUserError);
window.addEventListener('recordschange', function () {
  fillUserBranches();
  loadUsers().catch(showUserError);
});
