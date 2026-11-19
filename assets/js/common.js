// Shared storage and branch helpers used by each page.
const STORAGE_KEY = 'katesGadgetsInventory';
const OLD_STORAGE_KEY = 'katesGadgetsInventoryDemo';
let data = loadData();
let branches = data.branches;
let currentBranch = localStorage.getItem('katesGadgetsCurrentBranch') || branches[0] || '';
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
      saved.products.forEach(function (product) {
        if (!product.stock || typeof product.stock !== 'object') product.stock = {};
        savedBranches.forEach(function (branch) {
          if (typeof product.stock[branch] !== 'number') product.stock[branch] = 0;
        });
        delete product.sku;
      });
      saved.sales.forEach(function (sale) {
        const product = saved.products.find(function (item) { return item.id === sale.productId; });
        if (!sale.category) sale.category = product ? product.category : 'Uncategorized';
        delete sale.sku;
      });
      saved.branches = savedBranches;
      return saved;
    }
  } catch (error) {
    console.warn('Saved records could not be read.', error);
  }
  return { branches: [], products: [], events: [], sales: [] };
}

function saveData() {
  try {
    data.branches = branches.slice();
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
  return '$' + Number(amount || 0).toFixed(2);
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
    context.fillText('$' + Math.round(max * (3 - line) / 3), left - 7, y);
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
    branchSelect.innerHTML = '<option value="">Choose your location</option>' + branches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    branchSelect.value = currentBranch;
    branchSelect.disabled = branches.length === 0;
  }

  document.querySelectorAll('.current-branch').forEach(function (item) {
    item.textContent = currentBranch || 'your actual location';
  });

  const saleBranch = document.getElementById('sale-branch');
  if (saleBranch) {
    const oldBranch = saleBranch.value;
    saleBranch.innerHTML = '<option value="">Choose your location</option>' + branches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    saleBranch.value = branches.includes(oldBranch) ? oldBranch : currentBranch;
  }

  const transferFrom = document.getElementById('transfer-from');
  if (transferFrom) transferFrom.value = currentBranch;
  const transferTo = document.getElementById('transfer-to');
  if (transferTo) {
    transferTo.innerHTML = branches.filter(function (branch) {
      return branch !== currentBranch;
    }).map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
  }

  const analyticsBranch = document.getElementById('analytics-branch');
  if (analyticsBranch) {
    const oldBranch = analyticsBranch.value;
    analyticsBranch.innerHTML = '<option value="all">All branches</option>' + branches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    analyticsBranch.value = oldBranch === 'all' || branches.includes(oldBranch) ? oldBranch : 'all';
  }

  fillCategorySelect('sale-category', 'All categories');
  fillCategorySelect('analytics-category', 'All categories');

  const notice = document.getElementById('storage-note-text');
  if (notice) {
    notice.textContent = branches.length ?
      'Your records are saved in this browser only. They are not shared or synced between devices.' :
      'Start by adding your actual branch location with the ＋ Branch button. Records stay in this browser and are not shared online.';
  }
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
  branchForm.reset();
  branchModalMode = 'add';
  document.getElementById('branch-modal-title').textContent = 'Add your branch';
  document.querySelector('#branch-form button[type="submit"]').textContent = 'Add branch';
  document.getElementById('rename-branch-button').hidden = !currentBranch;
  document.getElementById('branch-message').textContent = '';
  branchModal.hidden = false;
  document.getElementById('branch-name').focus();
}

function closeBranchModal() {
  branchModal.hidden = true;
}

function updatePageAfterChange() {
  fillSharedControls();
  window.dispatchEvent(new Event('recordschange'));
}

const branchSelect = document.getElementById('branch-select');
const branchModal = document.getElementById('branch-modal');
const branchForm = document.getElementById('branch-form');
let branchModalMode = 'add';

branchSelect.addEventListener('change', function () {
  currentBranch = branchSelect.value;
  if (currentBranch) localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  fillSharedControls();
  window.dispatchEvent(new Event('branchchange'));
});

document.getElementById('add-branch-button').addEventListener('click', openBranchModal);
document.getElementById('rename-branch-button').addEventListener('click', function () {
  branchModalMode = 'rename';
  document.getElementById('branch-modal-title').textContent = 'Enter your actual location';
  document.querySelector('#branch-form button[type="submit"]').textContent = 'Save location';
  document.getElementById('branch-name').value = currentBranch;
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

branchForm.addEventListener('submit', function (event) {
  event.preventDefault();
  const name = document.getElementById('branch-name').value.trim();
  const oldName = currentBranch;
  const message = document.getElementById('branch-message');
  if (!name) {
    message.textContent = 'Enter a branch name.';
    return;
  }
  if (branchModalMode === 'rename' && name === oldName) {
    message.textContent = 'Enter a different location name.';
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
    data.products.forEach(function (product) {
      product.stock[name] = Number(product.stock[oldName] || 0);
      delete product.stock[oldName];
    });
    data.sales.forEach(function (sale) {
      if (sale.branch === oldName) sale.branch = name;
    });
    data.events.forEach(function (item) {
      if (item.branch === oldName) item.branch = name;
      item.detail = String(item.detail || '').split(oldName).join(name);
    });
  } else {
    branches.push(name);
    data.products.forEach(function (product) { product.stock[name] = 0; });
  }
  currentBranch = name;
  localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  if (saveData()) {
    closeBranchModal();
    const saleBranch = document.getElementById('sale-branch');
    if (saleBranch) saleBranch.value = '';
    fillSharedControls();
    window.dispatchEvent(new Event('recordschange'));
    window.dispatchEvent(new Event('branchchange'));
  }
});

document.getElementById('clear-data').addEventListener('click', function () {
  if (!confirm('Clear all products, sales, and activity saved in this browser? This cannot be undone.')) return;
  data = { branches: branches.slice(), products: [], events: [], sales: [] };
  if (saveData()) updatePageAfterChange();
});

const pageName = document.body.dataset.page;
document.querySelectorAll('.nav-link').forEach(function (link) {
  if (link.dataset.page === pageName) link.classList.add('active');
});
document.getElementById('today-label').textContent = new Date().toLocaleDateString([], {
  weekday: 'short', month: 'short', day: 'numeric'
});
fillSharedControls();
