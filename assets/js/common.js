// Shared storage and branch helpers used by each page.
const STORAGE_KEY = 'katesGadgetsInventory';
const OLD_STORAGE_KEY = 'katesGadgetsInventoryDemo';
const OFFLINE_STATE_KEY = 'katesGadgetsOfflineState';
const OFFLINE_PENDING_PREFIX = 'katesGadgetsOfflinePending:';
const LEGACY_SUGGESTED_CATEGORIES = ['iPhone', 'Android Phone', 'iPad', 'Android Tablet', 'Other Gadgets'];
const LEGACY_SUGGESTED_BRANDS = [
  'Apple', 'Samsung', 'Xiaomi', 'Oppo', 'Vivo', 'Tecno', 'Infinix', 'Realme', 'Huawei', 'Lenovo'
];
function readOfflineBootstrap() {
  try {
    const saved = JSON.parse(localStorage.getItem(OFFLINE_STATE_KEY));
    if (saved && saved.user && typeof saved.user.id === 'string' &&
        saved.data && Array.isArray(saved.data.products) && Number.isSafeInteger(saved.revision)) {
      return saved;
    }
  } catch (error) {
    console.warn('Saved offline session could not be read.', error);
  }
  return null;
}

function offlinePendingKey(userId) {
  return OFFLINE_PENDING_PREFIX + encodeURIComponent(userId);
}

function readOfflinePending(userId) {
  if (!userId) return null;
  try {
    const pending = JSON.parse(localStorage.getItem(offlinePendingKey(userId)));
    if (pending && pending.userId === userId && Number.isSafeInteger(pending.revision) &&
        pending.data && Array.isArray(pending.data.products)) return pending;
  } catch (error) {
    console.warn('Offline changes could not be read.', error);
  }
  return null;
}

function offlineBaseForPending(pending) {
  if (pending.baseData) return pending.baseData;
  const cached = readOfflineBootstrap();
  return cached && cached.user.id === pending.userId && cached.revision === pending.revision ?
    cached.data : null;
}

function syncStatusFor(record) {
  if (record.offlinePending) return 'Pending';
  if (record.syncStatus === 'successful' || (record.offlineRecorded && record.syncedAt)) return 'Successful';
  return '';
}

const onlineBootstrap = window.__APP_BOOTSTRAP__ || null;
const cachedBootstrap = onlineBootstrap ? null : readOfflineBootstrap();
const appBootstrap = onlineBootstrap || cachedBootstrap;
const bootstrapPending = appBootstrap ? readOfflinePending(appBootstrap.user.id) : null;
const serverMode = Boolean(appBootstrap);
const offlineUnavailable = !appBootstrap && !navigator.onLine;
const emptyData = {
  branches: [], branchAddresses: {}, categories: [], brands: [],
  products: [], events: [], sales: [], transfers: [], receipts: []
};
let data = appBootstrap ? (bootstrapPending ? bootstrapPending.data : appBootstrap.data) :
  (offlineUnavailable ? emptyData : loadData());
let persistedData = appBootstrap ? JSON.parse(JSON.stringify(data)) : null;
let branches = data.branches;
let currentUser = appBootstrap ? appBootstrap.user : {
  id: '',
  username: '',
  displayName: offlineUnavailable ? 'Offline' : 'Kate',
  role: offlineUnavailable ? 'offline-unavailable' : 'admin',
  branch: null
};
let dataRevision = appBootstrap ? (bootstrapPending ? bootstrapPending.revision : appBootstrap.revision) : 0;
let currentBranch = isBranchScopedRole(currentUser.role) ? currentUser.branch :
  (localStorage.getItem('katesGadgetsCurrentBranch') || branches[0] || '');
if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';
let syncInProgress = false;
let offlineStatusBanner = null;

function isBranchScopedRole(role) {
  return role === 'staff' || role === 'branch_manager';
}

const PRODUCT_REGIONS = [
  { code: 'LL/A', region: 'United States' },
  { code: 'ZP/A', region: 'Hong Kong / Macau (older assignments)' },
  { code: 'CH/A', region: 'Mainland China' },
  { code: 'J/A', region: 'Japan' },
  { code: 'KH/A', region: 'South Korea' },
  { code: 'ZA/A', region: 'Singapore (older assignments; varies by generation)' },
  { code: 'B/A', region: 'United Kingdom / Ireland' },
  { code: 'ZD/A', region: 'Germany and several European markets' },
  { code: 'X/A', region: 'Australia / New Zealand' },
  { code: 'C/A', region: 'Canada (older assignments)' },
  { code: 'VC/A', region: 'Canada (newer reported assignment)' },
  { code: 'HN/A', region: 'India' },
  { code: 'AE/A', region: 'United Arab Emirates / Middle East (older assignments)' },
  { code: 'AH/A', region: 'UAE / Saudi Arabia and Gulf markets' },
  { code: 'TA/A', region: 'Taiwan' },
  { code: 'TU/A', region: 'Turkey' },
  { code: 'MY/A', region: 'Malaysia' },
  { code: 'TH/A', region: 'Thailand' },
  { code: 'VN/A', region: 'Vietnam' },
  { code: 'E/A', region: 'Mexico' },
  { code: 'LZ/A', region: 'Chile / Paraguay / Uruguay' },
  { code: 'BR/A', region: 'Brazil' },
  { code: 'FN/A', region: 'France' },
  { code: 'FB/A', region: 'France / Luxembourg (older assignments)' },
  { code: 'T/A', region: 'Italy' },
  { code: 'Y/A', region: 'Spain' },
  { code: 'QL/A', region: 'Italy / Spain / Portugal (reported assignments)' },
  { code: 'DN/A', region: 'Germany / selected European markets' },
  { code: 'FD/A', region: 'Switzerland / Liechtenstein / Austria' },
  { code: 'NF/A', region: 'Belgium / France / Luxembourg' },
  { code: 'RU/A', region: 'Russia' },
  { code: 'QN/A', region: 'United Kingdom (newer reported assignment)' }
];

function productRegionForCode(code) {
  return PRODUCT_REGIONS.find(function (item) { return item.code === code; }) || null;
}

function productRegionMarkup(code) {
  const region = productRegionForCode(code);
  if (!region) return '—';
  return '<span class="region-display" title="' + escapeHtml(region.region) + '">' +
    '<span>' + escapeHtml(region.code) + '</span><span class="region-name">' +
    escapeHtml(region.region) + '</span></span>';
}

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
        product.imeis = recordImeis(product);
        delete product.imei;
        const hasTrackingChoice = typeof product.usesImei === 'boolean';
        product.usesImei = hasTrackingChoice ? product.usesImei : product.imeis.length > 0;
        if (product.imeis.length === 0 && !hasTrackingChoice) {
          Object.keys(product.stock).forEach(function (branch) { product.stock[branch] = 0; });
        }
        product.registeredBranch = product.registeredBranch || Object.keys(product.stock).find(function (branch) {
          return Number(product.stock[branch]) === 1;
        }) || '';
        savedBranches.forEach(function (branch) {
          if (typeof product.stock[branch] !== 'number') product.stock[branch] = 0;
        });
        if (!['Brand New', 'Secondhand'].includes(product.condition)) {
          product.condition = 'Brand New';
        }
        const savedConditionPrices = product.conditionPrices || {};
        product.conditionPrices = {
          'Brand New': Number(savedConditionPrices['Brand New'] ?? product.price ?? 0),
          'Secondhand': Number(savedConditionPrices['Secondhand'] ?? product.price ?? 0)
        };
        const savedSpecifications = product.specifications && typeof product.specifications === 'object' &&
          !Array.isArray(product.specifications) ? product.specifications : {};
        product.specifications = {};
        ['brand', 'model', 'variant', 'ram', 'color', 'countryOfOrigin', 'other'].forEach(function (field) {
          product.specifications[field] = typeof savedSpecifications[field] === 'string' ?
            savedSpecifications[field] : '';
        });
        if (!product.registeredBy) product.registeredBy = '';
        if (!product.registeredAt) product.registeredAt = '';
        if (!product.modifiedBy) product.modifiedBy = '';
        if (!product.modifiedAt) product.modifiedAt = '';
        delete product.sku;
      });
      if (!Array.isArray(saved.transfers)) saved.transfers = [];
      if (!Array.isArray(saved.receipts)) saved.receipts = [];
      saved.sales.concat(saved.transfers, saved.receipts).forEach(function (record) {
        record.imeis = recordImeis(record);
        delete record.imei;
      });
      saved.sales.forEach(function (sale) {
        const product = saved.products.find(function (item) { return item.id === sale.productId; });
        if (!sale.category) sale.category = product ? product.category : 'Uncategorized';
        if (!sale.condition) sale.condition = product ? (product.condition || 'Brand New') : 'Brand New';
        delete sale.sku;
      });
      saved.branches = savedBranches;
      saved.branchAddresses = branchAddresses;
      saved.categories = removeLegacySuggestions(saved.categories, LEGACY_SUGGESTED_CATEGORIES);
      saved.brands = removeLegacySuggestions(saved.brands, LEGACY_SUGGESTED_BRANDS);
      saved.products.forEach(function (product) {
        saved.categories = addCatalogValue(saved.categories, product.category);
        saved.brands = addCatalogValue(saved.brands, product.specifications.brand);
      });
      return saved;
    }
  } catch (error) {
    console.warn('Saved records could not be read.', error);
  }
  return {
    branches: [],
    branchAddresses: {},
    categories: [],
    brands: [],
    products: [],
    events: [],
    sales: [],
    transfers: [],
    receipts: []
  };
}

function getAccessibleBranches() {
  return isBranchScopedRole(currentUser.role) ? [currentUser.branch] : branches.slice();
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
    field.readOnly = isBranchScopedRole(currentUser.role);
    if (isBranchScopedRole(currentUser.role)) field.value = currentUser.displayName;
  });
  document.querySelectorAll('[data-staff-for="dispatch"], [data-staff-for="receive"]').forEach(function (field) {
    field.readOnly = isBranchScopedRole(currentUser.role);
    if (isBranchScopedRole(currentUser.role)) field.value = currentUser.displayName;
  });
}

function restorePersistedData() {
  if (!serverMode || !persistedData) return;
  data = JSON.parse(JSON.stringify(persistedData));
  branches = data.branches;
  if (isBranchScopedRole(currentUser.role)) currentBranch = currentUser.branch;
  else if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';
  if (currentBranch) localStorage.setItem('katesGadgetsCurrentBranch', currentBranch);
  fillSharedControls();
  window.dispatchEvent(new Event('recordschange'));
  window.dispatchEvent(new Event('branchchange'));
}

function showOfflineStatus(message, isError) {
  if (!message) {
    if (offlineStatusBanner) offlineStatusBanner.remove();
    offlineStatusBanner = null;
    return;
  }
  if (!offlineStatusBanner) {
    offlineStatusBanner = document.createElement('div');
    offlineStatusBanner.id = 'offline-status';
    offlineStatusBanner.setAttribute('role', 'status');
    offlineStatusBanner.setAttribute('aria-live', 'polite');
    Object.assign(offlineStatusBanner.style, {
      position: 'fixed',
      left: '12px',
      right: '12px',
      bottom: '12px',
      zIndex: '10000',
      padding: '12px 16px',
      borderRadius: '8px',
      color: '#fff',
      font: '600 14px/1.4 system-ui, sans-serif',
      boxShadow: '0 4px 16px rgba(0,0,0,.2)'
    });
    document.body.appendChild(offlineStatusBanner);
  }
  offlineStatusBanner.style.backgroundColor = isError ? '#8a2c20' : '#263b32';
  offlineStatusBanner.textContent = message;
}

function saveConfirmation(sharedMessage, browserMessage) {
  if (serverMode && readOfflinePending(currentUser.id)) {
    return 'Pending — saved on this device only. It will sync when your connection returns.';
  }
  return serverMode ? sharedMessage : (browserMessage || sharedMessage);
}

function saveOfflinePending() {
  const previous = readOfflinePending(currentUser.id);
  const baseData = previous ? offlineBaseForPending(previous) : persistedData;
  const baseline = baseData || {};
  ['products', 'events', 'sales', 'transfers', 'receipts'].forEach(function (collection) {
    const savedById = new Map((baseline[collection] || []).map(function (record) {
      return [String(record.id), record];
    }));
    data[collection].forEach(function (record) {
      const saved = savedById.get(String(record.id));
      if (!saved || !offlineMerge.valuesEqual(saved, record)) record.offlinePending = true;
      if (collection === 'sales' && !saved) record.offlineRecorded = true;
    });
  });
  const pending = {
    userId: currentUser.id,
    revision: previous ? previous.revision : dataRevision,
    version: previous && Number.isSafeInteger(previous.version) ? previous.version + 1 : 1,
    baseData: baseData ? JSON.parse(JSON.stringify(baseData)) : null,
    data: JSON.parse(JSON.stringify(data)),
    updatedAt: new Date().toISOString()
  };
  try {
    localStorage.setItem(offlinePendingKey(currentUser.id), JSON.stringify(pending));
    persistedData = JSON.parse(JSON.stringify(data));
    return true;
  } catch (error) {
    console.error('Offline changes could not be stored on this device.', error);
    return false;
  }
}

function saveOfflineBootstrap(savedData, revision) {
  if (!currentUser.id) return false;
  try {
    localStorage.setItem(OFFLINE_STATE_KEY, JSON.stringify({
      user: currentUser,
      data: savedData,
      revision: revision,
      savedAt: new Date().toISOString()
    }));
    return true;
  } catch (error) {
    console.error('Offline inventory could not be cached on this device.', error);
    return false;
  }
}

function applySharedData(savedData, revision, baselineData) {
  data = savedData;
  persistedData = JSON.parse(JSON.stringify(baselineData || savedData));
  branches = data.branches;
  dataRevision = revision;
  if (isBranchScopedRole(currentUser.role)) currentBranch = currentUser.branch;
  else if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';
  fillSharedControls();
  window.dispatchEvent(new Event('recordschange'));
  window.dispatchEvent(new Event('branchchange'));
}

function showSyncSuccess(message) {
  showOfflineStatus(message, false);
  window.setTimeout(function () {
    if (navigator.onLine && !readOfflinePending(currentUser.id) &&
        offlineStatusBanner && offlineStatusBanner.textContent === message) {
      showOfflineStatus(null);
    }
  }, 8000);
}

async function rebaseOfflinePending(pending) {
  const response = await fetch('/api/data', { cache: 'no-store' });
  let latest;
  try {
    latest = await response.json();
  } catch {
    throw new Error('The shared inventory returned an invalid response while syncing.');
  }
  if (!response.ok) throw new Error(latest.error || 'The latest shared inventory could not be loaded.');

  const currentPending = readOfflinePending(currentUser.id) || pending;
  const baseData = offlineBaseForPending(currentPending);
  if (!baseData) {
    throw new Error('These older offline changes cannot be safely merged automatically. Keep this device and ask an administrator to reconcile them.');
  }
  const merged = offlineMerge.mergeOfflineSnapshots(baseData, currentPending.data, latest.data);
  if (offlineMerge.valuesEqual(merged, latest.data)) {
    if (!saveOfflineBootstrap(latest.data, latest.revision)) {
      throw new Error('The changes are already in the database, but this device could not refresh its offline copy.');
    }
    localStorage.removeItem(offlinePendingKey(currentUser.id));
    applySharedData(latest.data, latest.revision);
    showSyncSuccess('Changes verified and saved to the shared database.');
    return null;
  }

  currentPending.baseData = latest.data;
  currentPending.revision = latest.revision;
  currentPending.data = merged;
  currentPending.version = Number.isSafeInteger(currentPending.version) ? currentPending.version + 1 : 1;
  currentPending.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(offlinePendingKey(currentUser.id), JSON.stringify(currentPending));
  } catch (error) {
    console.error('Rebased offline changes could not be stored on this device.', error);
    throw new Error('The updated pending changes could not be stored on this device.');
  }
  applySharedData(merged, latest.revision, latest.data);
  showOfflineStatus('Rechecking pending changes against the latest shared inventory…', false);
  return currentPending;
}

async function saveSyncedOfflineChanges(pending, result) {
  if (!saveOfflineBootstrap(result.data, result.revision)) {
    throw new Error('Changes reached the database, but this device could not update its offline copy.');
  }
  const latestPending = readOfflinePending(currentUser.id);
  if (latestPending && latestPending.version !== pending.version) {
    const merged = offlineMerge.mergeOfflineSnapshots(pending.data, latestPending.data, result.data);
    latestPending.baseData = result.data;
    latestPending.revision = result.revision;
    latestPending.data = merged;
    latestPending.version = Number.isSafeInteger(latestPending.version) ? latestPending.version + 1 : 1;
    latestPending.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(offlinePendingKey(currentUser.id), JSON.stringify(latestPending));
    } catch (error) {
      console.error('Newer offline changes could not be prepared for sync.', error);
      throw new Error('Earlier changes synced, but newer changes remain only on this device.');
    }
    applySharedData(merged, result.revision, result.data);
    showOfflineStatus('Earlier changes synced. Newer changes are still pending.', false);
    window.setTimeout(function () { syncOfflinePending(); }, 0);
    return true;
  }

  localStorage.removeItem(offlinePendingKey(currentUser.id));
  applySharedData(result.data, result.revision);
  showSyncSuccess('Changes verified and saved to the shared database.');
  return true;
}

async function syncOfflinePending() {
  if (syncInProgress || !navigator.onLine || !serverMode) return false;
  if (!readOfflinePending(currentUser.id)) return true;
  syncInProgress = true;
  showOfflineStatus('Checking and syncing pending changes…', false);
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const pending = readOfflinePending(currentUser.id);
      if (!pending) return true;
      const response = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: pending.revision, data: pending.data })
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error('The server returned an invalid response.');
      }
      if (response.status === 409) {
        const rebased = await rebaseOfflinePending(pending);
        if (!rebased) return true;
        continue;
      }
      if (!response.ok) throw new Error(result.error || 'The server could not sync these changes.');
      return await saveSyncedOfflineChanges(pending, result);
    }
    throw new Error('The shared inventory kept changing. Pending changes are still saved on this device; try syncing again shortly.');
  } catch (error) {
    const message = error.message || 'Offline changes are still waiting to sync.';
    showOfflineStatus('Pending changes are not yet in the shared database. ' + message, true);
    console.error('Offline changes could not be synced.', error);
    return false;
  } finally {
    syncInProgress = false;
  }
}

async function refreshCachedOfflineState() {
  if (!navigator.onLine || !serverMode) return;
  const pending = readOfflinePending(currentUser.id);
  if (pending) {
    await syncOfflinePending();
    return;
  }
  try {
    const response = await fetch('/api/data', { cache: 'no-store' });
    if (!response.ok) throw new Error(response.status === 401 ?
      'Sign in again when the connection is available.' : 'The shared inventory could not be refreshed.');
    const result = await response.json();
    applySharedData(result.data, result.revision);
    saveOfflineBootstrap(result.data, result.revision);
    showOfflineStatus(null);
  } catch (error) {
    showOfflineStatus('Showing the last copy saved on this device. ' + error.message, true);
    console.error('Cached inventory could not be refreshed.', error);
  }
}

function keepChangeOnDevice(errorMessage) {
  if (!saveOfflinePending()) {
    restorePersistedData();
    window.alert('This change could not be saved to the server or this device. Check available browser storage and try again.');
    return false;
  }
  const reason = errorMessage ? ' ' + errorMessage : '';
  showOfflineStatus('Pending: changes are saved on this device only and are not yet in the shared inventory.' + reason, true);
  return true;
}

async function saveData() {
  data.branches = branches.slice();
  if (serverMode) {
    if (!navigator.onLine || readOfflinePending(currentUser.id)) {
      if (!keepChangeOnDevice('It will sync when the connection is available.')) return false;
      if (navigator.onLine) await syncOfflinePending();
      return true;
    }
    try {
      const response = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: dataRevision, data: data })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The server could not save this change.');
      data = result.data;
      persistedData = JSON.parse(JSON.stringify(result.data));
      branches = data.branches;
      dataRevision = result.revision;
      if (!saveOfflineBootstrap(result.data, result.revision)) {
        showOfflineStatus('Your changes reached the shared inventory, but this device could not refresh its offline copy.', true);
      }
      return true;
    } catch (error) {
      console.error('Inventory changes could not be saved online.', error);
      return keepChangeOnDevice(error.message || 'They will sync when the connection is available.');
    }
  }

  if (offlineUnavailable) {
    window.alert('Offline access is not available on this device yet. Reconnect and sign in to cache the app first.');
    return false;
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

function conditionLabel(condition) {
  return condition === 'Secondhand' ? 'Pre-Owned' : (condition || 'Brand New');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (character) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
  });
}

function currentQuantity(product, branchName) {
  return Number((product.stock || {})[branchName || currentBranch] || 0);
}

function recordImeis(record) {
  if (Array.isArray(record.imeis)) return record.imeis.filter(function (imei) {
    return typeof imei === 'string' && imei.trim();
  }).map(function (imei) { return imei.trim(); });
  return typeof record.imei === 'string' && record.imei.trim() ? [record.imei.trim()] : [];
}

function formatImeis(record) {
  return recordImeis(record).join(', ');
}

function productIdentifierText(record) {
  const imeis = formatImeis(record);
  if (imeis) return 'IMEI(s) ' + imeis;
  const id = record.id || record.productId || '';
  return id ? 'Item ' + String(id).slice(-8) : 'No IMEI required';
}

function imeisAreValid(imeis) {
  return Array.isArray(imeis) && imeis.length >= 1 && imeis.length <= 2 &&
    imeis.every(function (imei) { return /^\d{15}$/.test(imei); }) &&
    new Set(imeis).size === imeis.length;
}

function sameImeis(left, right) {
  return JSON.stringify(recordImeis(left)) === JSON.stringify(recordImeis(right));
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
  const categories = normalizeCatalog(data.categories, []);
  data.products.forEach(function (product) {
    addCatalogValue(categories, product.category || '');
  });
  data.sales.forEach(function (sale) {
    addCatalogValue(categories, sale.category || '');
  });
  return categories.sort(function (a, b) { return a.localeCompare(b); });
}

function getBrands() {
  const brands = normalizeCatalog(data.brands, []);
  data.products.forEach(function (product) {
    const brand = product.specifications && product.specifications.brand;
    if (brand) addCatalogValue(brands, brand);
  });
  return brands.sort(function (a, b) { return a.localeCompare(b); });
}

function normalizeCatalog(values, defaults) {
  const items = [];
  (defaults || []).concat(Array.isArray(values) ? values : []).forEach(function (value) {
    if (typeof value !== 'string') return;
    const item = value.trim();
    if (!item || item.length > 80 || items.some(function (current) {
      return current.toLocaleLowerCase() === item.toLocaleLowerCase();
    })) return;
    items.push(item);
  });
  return items;
}

function removeLegacySuggestions(values, suggestions) {
  const legacyValues = suggestions.map(function (item) { return item.toLocaleLowerCase(); });
  return normalizeCatalog(values, []).filter(function (value) {
    return !legacyValues.includes(value.toLocaleLowerCase());
  });
}

function addCatalogValue(values, value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) return values;
  const item = value.trim();
  if (!values.some(function (current) {
    return current.toLocaleLowerCase() === item.toLocaleLowerCase();
  })) values.push(item);
  return values;
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function drawSalesChart(canvasId, emptyId, values, onBarClick, options) {
  const canvas = document.getElementById(canvasId);
  const empty = document.getElementById(emptyId);
  const chartOptions = options || {};
  const plottedValues = [];
  values.forEach(function (item) {
    const series = Array.isArray(item.series) && item.series.length ? item.series : [item];
    series.forEach(function (entry) {
      plottedValues.push({
        value: Number(entry.value) || 0,
        count: Number(entry.count) || 0
      });
    });
  });
  const hasSales = plottedValues.some(function (item) {
    return item.value > 0 || item.count > 0;
  });
  empty.hidden = hasSales;
  canvas.hidden = !hasSales;
  if (!hasSales) {
    canvas.onclick = null;
    canvas.onmousemove = null;
    canvas.onmouseleave = null;
    canvas.style.cursor = '';
    canvas.style.width = '';
    if (typeof chartOptions.onBarHover === 'function') chartOptions.onBarHover(null, null);
    return;
  }

  const containerWidth = canvas.parentElement ? canvas.parentElement.clientWidth : canvas.clientWidth;
  const minSlotWidth = Number(chartOptions.minSlotWidth) || 0;
  const width = minSlotWidth ?
    Math.max(containerWidth, minSlotWidth * values.length + 56) : containerWidth;
  canvas.style.width = minSlotWidth ? width + 'px' : '';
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
  const maxValue = Math.max.apply(null, plottedValues.map(function (item) { return item.value; }));
  const max = chartOptions.valueType === 'units' ?
    Math.max(1, Math.ceil(maxValue)) : (maxValue || 1) * 1.2;
  const selectableBars = [];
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
    const axisValue = max * (3 - line) / 3;
    context.fillText(chartOptions.valueType === 'units' ?
      String(Math.round(axisValue)) : '₱' + Math.round(axisValue), left - 7, y);
  }

  const step = chartWidth / values.length;
  values.forEach(function (item, index) {
    const series = Array.isArray(item.series) && item.series.length ? item.series : [item];
    const slotWidth = step / series.length;
    series.forEach(function (entry, seriesIndex) {
      const value = Number(entry.value) || 0;
      const count = Number(entry.count) || 0;
      const barWidth = Math.min(24, slotWidth * .6);
      const barHeight = value > 0 ? value / max * chartHeight : (count > 0 ? 2 : 0);
      const slotX = left + index * step + seriesIndex * slotWidth;
      const x = slotX + (slotWidth - barWidth) / 2;
      const y = top + chartHeight - barHeight;
      context.fillStyle = entry.color || '#e94d98';
      context.beginPath();
      if (context.roundRect) context.roundRect(x, y, barWidth, barHeight, [4, 4, 0, 0]);
      else context.rect(x, y, barWidth, barHeight);
      context.fill();
      if (value > 0 || count > 0) {
        selectableBars.push({
          x: slotX,
          y: top,
          width: slotWidth,
          height: chartHeight,
          item: item,
          series: entry
        });
      }
    });

    context.fillStyle = '#a77790';
    context.textAlign = 'center';
    context.textBaseline = 'top';
    const label = item.label.length > 12 ? item.label.slice(0, 11) + '…' : item.label;
    context.fillText(label, left + index * step + step / 2, height - 17);
  });
  function selectableBarAt(event) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const x = (event.clientX - bounds.left) * width / bounds.width;
    const y = (event.clientY - bounds.top) * height / bounds.height;
    return selectableBars.find(function (item) {
      return x >= item.x && x <= item.x + item.width &&
        y >= item.y && y <= item.y + item.height;
    }) || null;
  }

  if (typeof onBarClick === 'function' || typeof chartOptions.onBarHover === 'function') {
    canvas.style.cursor = 'pointer';
  } else {
    canvas.style.cursor = '';
  }
  if (typeof onBarClick === 'function') {
    canvas.onclick = function (event) {
      const bar = selectableBarAt(event);
      if (bar) onBarClick(bar.item, bar.series);
    };
  } else {
    canvas.onclick = null;
  }
  if (typeof chartOptions.onBarHover === 'function') {
    let hoveredBar = null;
    canvas.onmousemove = function (event) {
      const bar = selectableBarAt(event);
      if (bar === hoveredBar) return;
      hoveredBar = bar;
      chartOptions.onBarHover(bar ? bar.item : null, bar ? bar.series : null, event);
    };
    canvas.onmouseleave = function (event) {
      if (!hoveredBar) return;
      hoveredBar = null;
      chartOptions.onBarHover(null, null, event);
    };
  } else {
    canvas.onmousemove = null;
    canvas.onmouseleave = null;
  }
}

function fillSharedControls() {
  if (!branches.includes(currentBranch)) currentBranch = branches[0] || '';

  const branchSelect = document.getElementById('branch-select');
  if (branchSelect) {
    const accessibleBranches = getAccessibleBranches();
    let assignedBranchLabel = document.getElementById('staff-branch-label');
    if (isBranchScopedRole(currentUser.role) && !assignedBranchLabel) {
      assignedBranchLabel = document.createElement('span');
      assignedBranchLabel.id = 'staff-branch-label';
      assignedBranchLabel.className = 'branch-select assigned-branch';
      assignedBranchLabel.setAttribute('role', 'status');
      assignedBranchLabel.setAttribute('aria-label', 'Your assigned branch');
      branchSelect.insertAdjacentElement('afterend', assignedBranchLabel);
    }
    branchSelect.innerHTML = '<option value="">Choose your location</option>' + accessibleBranches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('');
    branchSelect.value = currentBranch;
    branchSelect.disabled = isBranchScopedRole(currentUser.role) || accessibleBranches.length === 0;
    branchSelect.hidden = isBranchScopedRole(currentUser.role);
    if (assignedBranchLabel) {
      assignedBranchLabel.textContent = currentBranch || 'No branch assigned';
      assignedBranchLabel.hidden = !isBranchScopedRole(currentUser.role);
    }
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
    if (isBranchScopedRole(currentUser.role)) {
      analyticsBranch.innerHTML = accessibleBranches.map(function (branch) {
        return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
      }).join('');
      analyticsBranch.value = currentBranch;
      analyticsBranch.disabled = true;
    } else {
      analyticsBranch.innerHTML = '<option value="all">All branches</option>' + accessibleBranches.map(function (branch) {
        return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
      }).join('');
      analyticsBranch.value = oldBranch === 'all' || accessibleBranches.includes(oldBranch) ? oldBranch : 'all';
      analyticsBranch.disabled = false;
    }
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
        product.stock = product.stock || {};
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
    data.products.forEach(function (product) {
      product.stock = product.stock || {};
      product.stock[name] = 0;
    });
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
    if (!navigator.onLine) {
      window.alert('You are offline. Stay signed in on this device until your changes sync and you can sign out securely.');
      return;
    }
    if (readOfflinePending(currentUser.id) && !await syncOfflinePending()) {
      window.alert('Your unsynced changes are still saved on this device. Reconnect and sync them before signing out.');
      return;
    }
    try {
      const response = await fetch('/api/logout', { method: 'POST' });
      if (!response.ok) throw new Error('The server could not sign you out.');
      localStorage.removeItem(OFFLINE_STATE_KEY);
      localStorage.removeItem(offlinePendingKey(currentUser.id));
      window.location.replace('/login.html');
    } catch (error) {
      console.error('Could not contact the server while signing out.', error);
      window.alert('You could not be signed out. Check your connection and try again.');
    }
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

if (offlineUnavailable) {
  showOfflineStatus('Offline access is not available on this device yet. Reconnect and sign in to load and cache your inventory.', true);
} else if (!navigator.onLine) {
  showOfflineStatus(readOfflinePending(currentUser.id) ?
    'Offline mode: changes are saved on this device and will sync when the connection returns.' :
    'Offline mode: showing the last inventory saved on this device. Changes will sync when the connection returns.', false);
} else if (bootstrapPending) {
  showOfflineStatus('Syncing changes saved on this device…', false);
}

window.addEventListener('offline', function () {
  if (serverMode) {
    showOfflineStatus(readOfflinePending(currentUser.id) ?
      'Offline mode: changes are saved on this device and will sync when the connection returns.' :
      'Offline mode: showing the last inventory saved on this device. Changes will sync when the connection returns.', false);
  }
});
window.addEventListener('online', function () {
  if (readOfflinePending(currentUser.id)) syncOfflinePending();
  else if (cachedBootstrap) refreshCachedOfflineState();
  else showOfflineStatus(null);
});

if (onlineBootstrap && !bootstrapPending) {
  if (!saveOfflineBootstrap(onlineBootstrap.data, onlineBootstrap.revision)) {
    showOfflineStatus('Offline access could not be enabled because this browser could not store a local copy.', true);
  }
}
if (cachedBootstrap && navigator.onLine) refreshCachedOfflineState();
else if (bootstrapPending && navigator.onLine) syncOfflinePending();

if ('serviceWorker' in navigator) {
  const preparingOfflineCache = !navigator.serviceWorker.controller;
  if (preparingOfflineCache && navigator.onLine) {
    showOfflineStatus('Preparing offline access on this device…', false);
  }
  navigator.serviceWorker.register('/service-worker.js').then(function () {
    return navigator.serviceWorker.ready;
  }).then(function () {
    if (!preparingOfflineCache || !navigator.onLine || readOfflinePending(currentUser.id)) return;
    showOfflineStatus('Offline access is ready on this device.', false);
    window.setTimeout(function () {
      if (navigator.onLine && !readOfflinePending(currentUser.id)) showOfflineStatus(null);
    }, 5000);
  }).catch(function (error) {
    console.error('Offline app files could not be cached.', error);
    if (navigator.onLine) showOfflineStatus('Offline app files could not be prepared. Keep this page open while connected and try again.', true);
  });
}

fillSharedControls();
