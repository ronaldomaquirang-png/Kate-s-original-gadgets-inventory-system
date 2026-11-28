// Shared storage and branch helpers used by each page.
const STORAGE_KEY = 'katesGadgetsInventory';
const OLD_STORAGE_KEY = 'katesGadgetsInventoryDemo';
const appBootstrap = window.__APP_BOOTSTRAP__ || null;
const serverMode = Boolean(appBootstrap);
let data = appBootstrap ? appBootstrap.data : loadData();
let persistedData = appBootstrap ? JSON.parse(JSON.stringify(appBootstrap.data)) : null;
let branches = data.branches;
let currentUser = appBootstrap ? appBootstrap.user : {
  id: '',
  username: '',
  displayName: 'Kate',
  role: 'admin',
  branch: null
};
let dataRevision = appBootstrap ? appBootstrap.revision : 0;
let currentBranch = currentUser.role === 'staff' ? currentUser.branch :
  (localStorage.getItem('katesGadgetsCurrentBranch') || branches[0] || '');
if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';

function loadData() {
  try {
    const savedText = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_STORAGE_KEY);
    const saved = JSON.parse(savedText);
    if (saved && Array.isArray(saved.products) && Array.isArray(saved.events) && Array.isArray(saved.sales)) {
      let savedBranches = Array.isArray(saved.branches) ? saved.branches.slice() : [];
      if (!Array.isArray(saved.branches)) {
        saved.sales.concat(saved.events).forEach(function (item) {
          if (item.branch && !savedBranches.includes(item.branch)) savedBranches.push(item.branch);
        });
        saved.products.forEach(function (product) {
          if (!product.stock || typeof product.stock !== 'object') product.stock = {};
          Object.keys(product.stock).forEach(function (branch) {
            if (Number(product.stock[branch]) > 0 && !savedBranches.includes(branch)) savedBranches.push(branch);
          });
        });
      }
      savedBranches = savedBranches.filter(function (branch, index) {
        return typeof branch === 'string' && branch.trim() && savedBranches.indexOf(branch) === index;
      });
      const savedBranchAddresses = saved.branchAddresses && typeof saved.branchAddresses === 'object' &&
        !Array.isArray(saved.branchAddresses) ? saved.branchAddresses : {};
      const branchAddresses = {};
      savedBranches.forEach(function (branch) {
        branchAddresses[branch] = typeof savedBranchAddresses[branch] === 'string' ?
          savedBranchAddresses[branch] : '';
      });
      saved.products.forEach(function (product) {
        if (!product.stock || typeof product.stock !== 'object') product.stock = {};
        savedBranches.forEach(function (branch) {
          if (typeof product.stock[branch] !== 'number') product.stock[branch] = 0;
        });
        const savedSpecifications = product.specifications && typeof product.specifications === 'object' &&
          !Array.isArray(product.specifications) ? product.specifications : {};
        product.specifications = {};
        ['brand', 'model', 'variant', 'ram', 'color'].forEach(function (field) {
          product.specifications[field] = typeof savedSpecifications[field] === 'string' ?
            savedSpecifications[field] : '';
        });
        delete product.sku;
      });
      saved.sales.forEach(function (sale) {
        const product = saved.products.find(function (item) { return item.id === sale.productId; });
        if (!sale.category) sale.category = product ? product.category : 'Uncategorized';
        delete sale.sku;
      });
      if (!Array.isArray(saved.transfers)) saved.transfers = [];
      if (!Array.isArray(saved.receipts)) saved.receipts = [];
      saved.branches = savedBranches;
      saved.branchAddresses = branchAddresses;
      return saved;
    }
  } catch (error) {
    console.warn('Saved records could not be read.', error);
  }
  return { branches: [], branchAddresses: {}, products: [], events: [], sales: [], transfers: [], receipts: [] };
}

function getAccessibleBranches() {
  return currentUser.role === 'staff' ? [currentUser.branch] : branches.slice();
}

function fillActorFields() {
  [
    'sale-sold-by',
    'transfer-by',
    'request-by',
    'dispatch-by',
    'receive-by',
    'restock-by'
  ].forEach(function (id) {
    const field = document.getElementById(id);
    if (!field) return;
    field.readOnly = currentUser.role === 'staff';
    if (currentUser.role === 'staff') field.value = currentUser.displayName;
  });
  document.querySelectorAll('[data-staff-for="dispatch"], [data-staff-for="receive"]').forEach(function (field) {
    field.readOnly = currentUser.role === 'staff';
    if (currentUser.role === 'staff') field.value = currentUser.displayName;
  });
}

function restorePersistedData() {
  if (!serverMode || !persistedData) return;
  data = JSON.parse(JSON.stringify(persistedData));
  branches = data.branches;
  if (currentUser.role === 'staff') currentBranch = currentUser.branch;
  else if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';
  if (currentBranch) localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  fillSharedControls();
  window.dispatchEvent(new Event('recordschange'));
  window.dispatchEvent(new Event('branchchange'));
}

async function saveData() {
  data.branches = branches.slice();
  if (serverMode) {
    try {
      const response = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: dataRevision, data: data })
      });
      const result = await response.json();
      if (response.status === 401) {
        window.location.replace('/login.html');
        return false;
      }
      if (!response.ok) throw new Error(result.error || 'The server could not save this change.');
      data = result.data;
      persistedData = JSON.parse(JSON.stringify(result.data));
      branches = data.branches;
      dataRevision = result.revision;
      return true;
    } catch (error) {
      restorePersistedData();
      window.alert(error.message || 'The server could not save this change. Check your connection and try again.');
      console.error('Inventory changes could not be saved.', error);
      return false;
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (error) {
    alert('The browser could not save this change. Check local storage space or browser settings.');
    console.error('Records could not be saved.', error);
    return false;
  }
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function money(amount) {
  return '₱' + Number(amount || 0).toFixed(2);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (character) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
  });
}

function currentQuantity(product, branchName) {
  return Number(product.stock[branchName || currentBranch] || 0);
}

function addEvent(type, title, detail, branchName) {
  data.events.unshift({
    id: makeId(),
    type: type,
    title: title,
    detail: detail,
    branch: branchName || currentBranch,
    date: new Date().toISOString()
  });
}

function getCategories() {
  const categories = [];
  data.products.forEach(function (product) {
    if (product.category && !categories.includes(product.category)) categories.push(product.category);
  });
  data.sales.forEach(function (sale) {
    if (sale.category && !categories.includes(sale.category)) categories.push(sale.category);
  });
  return categories.sort(function (a, b) { return a.localeCompare(b); });
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function drawSalesChart(canvasId, emptyId, values) {
  const canvas = document.getElementById(canvasId);
  const empty = document.getElementById(emptyId);
  const hasSales = values.some(function (item) { return item.value > 0; });
  empty.hidden = hasSales;
  canvas.hidden = !hasSales;
  if (!hasSales) return;

  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  context.clearRect(0, 0, width, height);

  const left = 48, right = 8, top = 14, bottom = 25;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const max = Math.max.apply(null, values.map(function (item) { return item.value; })) * 1.2;
  context.font = '12px Segoe UI';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let line = 0; line <= 3; line++) {
    const y = top + chartHeight * line / 3;
    context.strokeStyle = '#f4d9e7';
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(width - right, y);
    context.stroke();
    context.fillStyle = '#ae7e96';
    context.fillText('₱' + Math.round(max * (3 - line) / 3), left - 7, y);
  }

  const step = chartWidth / values.length;
  values.forEach(function (item, index) {
    const barWidth = Math.min(24, step * .48);
    const barHeight = item.value / max * chartHeight;
    const x = left + index * step + (step - barWidth) / 2;
    const y = top + chartHeight - barHeight;
    context.fillStyle = '#e94d98';
    context.beginPath();
    if (context.roundRect) context.roundRect(x, y, barWidth, barHeight, [4, 4, 0, 0]);
    else context.rect(x, y, barWidth, barHeight);
    context.fill();
    context.fillStyle = '#a77790';
    context.textAlign = 'center';
    context.textBaseline = 'top';
    const label = item.label.length > 12 ? item.label.slice(0, 11) + '…' : item.label;
    context.fillText(label, x + barWidth / 2, height - 17);
  });
}

function fillSharedControls() {
  if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';

  const branchSelect = document.getElementById('branch-select');
  if (branchSelect) {
    const accessibleBranches = getAccessibleBranches();
    branchSelect.innerHTML = '<option value="">Choose your location</option>' + accessibleBranches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    branchSelect.value = currentBranch;
    branchSelect.disabled = currentUser.role === 'staff' || accessibleBranches.length === 0;
  }
  const addBranchButton = document.getElementById('add-branch-button');
  if (addBranchButton) addBranchButton.hidden = currentUser.role !== 'admin';
  const userAccountsLink = document.getElementById('user-accounts-link');
  if (userAccountsLink) userAccountsLink.hidden = !serverMode || currentUser.role !== 'admin';
  const logoutButton = document.getElementById('logout-button');
  if (logoutButton) logoutButton.hidden = !serverMode;

  document.querySelectorAll('.current-branch').forEach(function (item) {
    item.textContent = currentBranch || 'your actual location';
  });

  const saleBranch = document.getElementById('sale-branch');
  if (saleBranch) {
    const oldBranch = saleBranch.value;
    const accessibleBranches = getAccessibleBranches();
    saleBranch.innerHTML = '<option value="">Choose your location</option>' + accessibleBranches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    saleBranch.value = accessibleBranches.includes(oldBranch) ? oldBranch : currentBranch;
  }

  const transferFrom = document.getElementById('transfer-from');
  if (transferFrom) transferFrom.value = currentBranch;
  const transferTo = document.getElementById('transfer-to');
  if (transferTo) {
    const oldDestination = transferTo.value;
    const destinations = branches.filter(function (branch) {
      return branch !== currentBranch;
    });
    transferTo.innerHTML = '<option value="">Choose a destination</option>' + destinations.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    transferTo.value = destinations.includes(oldDestination) ? oldDestination : '';
  }

  const analyticsBranch = document.getElementById('analytics-branch');
  if (analyticsBranch) {
    const oldBranch = analyticsBranch.value;
    const accessibleBranches = getAccessibleBranches();
    analyticsBranch.innerHTML = '<option value="all">All branches</option>' + accessibleBranches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    analyticsBranch.value = oldBranch === 'all' || accessibleBranches.includes(oldBranch) ? oldBranch : 'all';
  }

  fillCategorySelect('analytics-category', 'All categories');
  fillActorFields();

}

function fillCategorySelect(id, firstLabel) {
  const select = document.getElementById(id);
  if (!select) return;
  const oldCategory = select.value || 'all';
  const categories = getCategories();
  select.innerHTML = '<option value="all">' + firstLabel + '</option>' + categories.map(function (category) {
    return '<option value="' + escapeHtml(category) + '">' + escapeHtml(category) + '</option>';
  }).join('');
  select.value = oldCategory === 'all' || categories.includes(oldCategory) ? oldCategory : 'all';
}

function formatDate(date) {
  return new Date(date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function openBranchModal() {
  if (currentUser.role !== 'admin') return;
  branchForm.reset();
  branchModalMode = 'add';
  document.getElementById('branch-modal-title').textContent = 'Add your branch';
  document.querySelector('#branch-form button[type="submit"]').textContent = 'Add branch';
  document.getElementById('rename-branch-button').textContent = 'Edit current branch name/address';
  document.getElementById('rename-branch-button').hidden = !currentBranch;
  document.getElementById('branch-message').textContent = '';
  branchModal.hidden = false;
  document.getElementById('branch-name').focus();
}

function closeBranchModal() {
  branchModal.hidden = true;
}

const branchSelect = document.getElementById('branch-select');
const branchModal = document.getElementById('branch-modal');
const branchForm = document.getElementById('branch-form');
let branchModalMode = 'add';

branchSelect.addEventListener('change', function () {
  if (currentUser.role !== 'admin') return;
  currentBranch = branchSelect.value;
  if (currentBranch) localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  fillSharedControls();
  window.dispatchEvent(new Event('branchchange'));
});

document.getElementById('add-branch-button').addEventListener('click', openBranchModal);
document.getElementById('rename-branch-button').addEventListener('click', function () {
  if (currentUser.role !== 'admin') return;
  branchModalMode = 'rename';
  document.getElementById('branch-modal-title').textContent = 'Edit your branch';
  document.querySelector('#branch-form button[type="submit"]').textContent = 'Save branch';
  document.getElementById('branch-name').value = currentBranch;
  document.getElementById('branch-address').value = data.branchAddresses[currentBranch] || '';
  document.getElementById('branch-message').textContent = '';
  document.getElementById('branch-name').focus();
});
document.getElementById('close-branch-modal').addEventListener('click', closeBranchModal);
document.getElementById('cancel-branch').addEventListener('click', closeBranchModal);
branchModal.addEventListener('click', function (event) {
  if (event.target === branchModal) closeBranchModal();
});
document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && !branchModal.hidden) closeBranchModal();
});

branchForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (currentUser.role !== 'admin') return;
  const name = document.getElementById('branch-name').value.trim();
  const address = document.getElementById('branch-address').value.trim();
  const oldName = currentBranch;
  const message = document.getElementById('branch-message');
  if (!name) {
    message.textContent = 'Enter a branch name.';
    return;
  }
  if (!address) {
    message.textContent = 'Enter the store address.';
    return;
  }
  if (branchModalMode === 'rename' && name === oldName && address === (data.branchAddresses[oldName] || '')) {
    message.textContent = 'Change the branch name or store address.';
    return;
  }
  if (branches.some(function (branch) {
    return branch.toLowerCase() === name.toLowerCase() &&
      (branchModalMode !== 'rename' || branch !== oldName);
  })) {
    message.textContent = 'A branch with that name already exists.';
    return;
  }
  if (branchModalMode === 'rename') {
    const branchIndex = branches.indexOf(oldName);
    if (branchIndex === -1) return;
    branches[branchIndex] = name;
    delete data.branchAddresses[oldName];
    data.branchAddresses[name] = address;
    if (name !== oldName) {
      data.products.forEach(function (product) {
        product.stock[name] = Number(product.stock[oldName] || 0);
        delete product.stock[oldName];
      });
    }
    data.sales.forEach(function (sale) {
      if (sale.branch === oldName) sale.branch = name;
    });
    (data.transfers || []).forEach(function (transfer) {
      if (transfer.fromBranch === oldName) transfer.fromBranch = name;
      if (transfer.toBranch === oldName) transfer.toBranch = name;
    });
    (data.receipts || []).forEach(function (receipt) {
      if (receipt.branch === oldName) receipt.branch = name;
    });
    data.events.forEach(function (item) {
      if (item.branch === oldName) item.branch = name;
      item.detail = String(item.detail || '').split(oldName).join(name);
    });
  } else {
    branches.push(name);
    data.branchAddresses[name] = address;
    data.products.forEach(function (product) { product.stock[name] = 0; });
  }
  currentBranch = name;
  localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  if (await saveData()) {
    closeBranchModal();
    const saleBranch = document.getElementById('sale-branch');
    if (saleBranch) saleBranch.value = '';
    fillSharedControls();
    window.dispatchEvent(new Event('recordschange'));
    window.dispatchEvent(new Event('branchchange'));
  }
});

const logoutButton = document.getElementById('logout-button');
if (logoutButton) {
  logoutButton.addEventListener('click', async function () {
    if (!serverMode) return;
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch (error) {
      console.error('Could not contact the server while signing out.', error);
    }
    window.location.replace('/login.html');
  });
}

const pageName = document.body.dataset.page;
document.querySelectorAll('.nav-link').forEach(function (link) {
  if (link.dataset.page === pageName) link.classList.add('active');
});
document.getElementById('today-label').textContent = new Date().toLocaleDateString([], {
  weekday: 'short', month: 'short', day: 'numeric'
});
const greetingName = document.getElementById('greeting-name');
if (greetingName) greetingName.textContent = currentUser.displayName || 'Kate';
fillSharedControls();
