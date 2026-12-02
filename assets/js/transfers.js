function fillTransferProducts() {
  const select = document.getElementById('transfer-product');
  const selectedProduct = select.value;
  const availableProducts = data.products.filter(function (product) {
    return product.imei && currentQuantity(product, currentBranch) === 1;
  });
  select.innerHTML = '<option value="">Select an available phone</option>' + availableProducts.map(function (product) {
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      ' · IMEI ' + escapeHtml(product.imei) + '</option>';
  }).join('');
  if (availableProducts.some(function (product) { return product.id === selectedProduct; })) {
    select.value = selectedProduct;
  }
}

function fillRequestSources() {
  const select = document.getElementById('request-from');
  const selectedSource = select.value;
  const availableBranches = branches.filter(function (branch) { return branch !== currentBranch; });
  select.innerHTML = '<option value="">Choose a source branch</option>' + availableBranches.map(function (branch) {
    return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
  }).join('');
  select.value = availableBranches.includes(selectedSource) ? selectedSource : '';
  fillRequestProducts();
}

function fillRequestProducts() {
  const select = document.getElementById('request-product');
  const selectedProduct = select.value;
  const requestableProducts = data.products.filter(function (product) { return Boolean(product.imei); });
  select.innerHTML = '<option value="">Select a phone</option>' + requestableProducts.map(function (product) {
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      ' · IMEI ' + escapeHtml(product.imei) + ' (source availability confirmed when dispatched)</option>';
  }).join('');
  if (requestableProducts.some(function (product) { return product.id === selectedProduct; })) {
    select.value = selectedProduct;
  }
}

function renderTransferPage() {
  document.getElementById('transfer-from').value = currentBranch;
  fillTransferProducts();
  fillRequestSources();
  fillActorFields();
}

document.getElementById('request-from').addEventListener('change', fillRequestProducts);

document.getElementById('transfer-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('transfer-product').value;
  });
  const destination = document.getElementById('transfer-to').value;
  const transferredBy = document.getElementById('transfer-by').value.trim();
  const note = document.getElementById('transfer-note').value.trim();
  const message = document.getElementById('transfer-message');
  message.className = 'form-message';
  if (!currentBranch) { message.textContent = 'Add your actual branch location first.'; return; }
  if (!product || !product.imei) { message.textContent = 'Choose an available phone first.'; return; }
  if (!branches.includes(destination) || destination === currentBranch) {
    message.textContent = 'Choose a different destination branch.';
    return;
  }
  if (currentQuantity(product, currentBranch) !== 1) {
    message.textContent = 'That IMEI is no longer available at this branch.';
    return;
  }
  if (!transferredBy) { message.textContent = 'Enter who is sending this transfer.'; return; }

  const now = new Date().toISOString();
  product.stock[currentBranch] = 0;
  data.transfers.unshift({
    id: makeId(),
    kind: 'direct',
    status: 'outgoing',
    productId: product.id,
    productName: product.name,
    imei: product.imei,
    fromBranch: currentBranch,
    toBranch: destination,
    quantity: 1,
    note: note,
    requestedBy: '',
    transferredBy: transferredBy,
    receivedBy: '',
    requestedAt: now,
    dispatchedAt: now,
    receivedAt: ''
  });
  addEvent('transfer', 'Transfer sent: ' + product.name,
    'IMEI ' + product.imei + ' sent to ' + destination + ' by ' + transferredBy + (note ? ' · ' + note : ''), currentBranch);
  if (await saveData()) {
    document.getElementById('transfer-form').reset();
    renderTransferPage();
    message.textContent = 'Phone is outgoing. The destination branch can confirm receipt from Transfer tracking.';
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

document.getElementById('transfer-request-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  const source = document.getElementById('request-from').value;
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('request-product').value;
  });
  const requestedBy = document.getElementById('request-by').value.trim();
  const note = document.getElementById('request-note').value.trim();
  const message = document.getElementById('request-message');
  message.className = 'form-message';
  if (!currentBranch) { message.textContent = 'Add your actual branch location first.'; return; }
  if (!branches.includes(source) || source === currentBranch) {
    message.textContent = 'Choose another branch to request from.';
    return;
  }
  if (!product || !product.imei) { message.textContent = 'Choose a phone to request.'; return; }
  if (!requestedBy) { message.textContent = 'Enter who is requesting this phone.'; return; }

  const now = new Date().toISOString();
  data.transfers.unshift({
    id: makeId(),
    kind: 'request',
    status: 'pending',
    productId: product.id,
    productName: product.name,
    imei: product.imei,
    fromBranch: source,
    toBranch: currentBranch,
    quantity: 1,
    note: note,
    requestedBy: requestedBy,
    transferredBy: '',
    receivedBy: '',
    requestedAt: now,
    dispatchedAt: '',
    receivedAt: ''
  });
  addEvent('transfer', 'Phone requested: ' + product.name,
    'IMEI ' + product.imei + ' requested from ' + source + ' by ' + requestedBy +
      (note ? ' · ' + note : ''), currentBranch);
  if (await saveData()) {
    document.getElementById('transfer-request-form').reset();
    renderTransferPage();
    message.textContent = 'Request saved as pending. The source branch can dispatch the requested phone.';
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

window.addEventListener('branchchange', renderTransferPage);
window.addEventListener('recordschange', renderTransferPage);
renderTransferPage();
