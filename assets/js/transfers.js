function fillTransferProducts() {
  const select = document.getElementById('transfer-product');
  const selectedProduct = select.value;
  select.innerHTML = '<option value="">Select a product</option>' + data.products.map(function (product) {
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      ' (' + currentQuantity(product, currentBranch) + ' on hand)</option>';
  }).join('');
  if (data.products.some(function (product) { return product.id === selectedProduct; })) {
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
  select.innerHTML = '<option value="">Select a product</option>' + data.products.map(function (product) {
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      ' (source availability confirmed when dispatched)</option>';
  }).join('');
  if (data.products.some(function (product) { return product.id === selectedProduct; })) {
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
  const quantity = Number(document.getElementById('transfer-quantity').value);
  const transferredBy = document.getElementById('transfer-by').value.trim();
  const note = document.getElementById('transfer-note').value.trim();
  const message = document.getElementById('transfer-message');
  message.className = 'form-message';
  if (!currentBranch) { message.textContent = 'Add your actual branch location first.'; return; }
  if (!product) { message.textContent = 'Choose a product first.'; return; }
  if (!branches.includes(destination) || destination === currentBranch) {
    message.textContent = 'Choose a different destination branch.';
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    message.textContent = 'Quantity must be a whole number above zero.';
    return;
  }
  if (quantity > currentQuantity(product)) {
    message.textContent = 'Not enough stock at this branch (' + currentQuantity(product) + ' available).';
    return;
  }
  if (!transferredBy) { message.textContent = 'Enter who is sending this transfer.'; return; }

  const now = new Date().toISOString();
  product.stock[currentBranch] -= quantity;
  data.transfers.unshift({
    id: makeId(),
    kind: 'direct',
    status: 'outgoing',
    productId: product.id,
    productName: product.name,
    fromBranch: currentBranch,
    toBranch: destination,
    quantity: quantity,
    note: note,
    requestedBy: '',
    transferredBy: transferredBy,
    receivedBy: '',
    requestedAt: now,
    dispatchedAt: now,
    receivedAt: ''
  });
  addEvent('transfer', 'Transfer sent: ' + product.name,
    quantity + ' units sent to ' + destination + ' by ' + transferredBy + (note ? ' · ' + note : ''), currentBranch);
  if (await saveData()) {
    document.getElementById('transfer-form').reset();
    renderTransferPage();
    message.textContent = 'Transfer is outgoing. The destination branch can receive it from Transfer tracking.';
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
  const quantity = Number(document.getElementById('request-quantity').value);
  const requestedBy = document.getElementById('request-by').value.trim();
  const note = document.getElementById('request-note').value.trim();
  const message = document.getElementById('request-message');
  message.className = 'form-message';
  if (!currentBranch) { message.textContent = 'Add your actual branch location first.'; return; }
  if (!branches.includes(source) || source === currentBranch) {
    message.textContent = 'Choose another branch to request stock from.';
    return;
  }
  if (!product) { message.textContent = 'Choose a product first.'; return; }
  if (!Number.isInteger(quantity) || quantity < 1) {
    message.textContent = 'Quantity must be a whole number above zero.';
    return;
  }
  if (!requestedBy) { message.textContent = 'Enter who is requesting this stock.'; return; }

  const now = new Date().toISOString();
  data.transfers.unshift({
    id: makeId(),
    kind: 'request',
    status: 'pending',
    productId: product.id,
    productName: product.name,
    fromBranch: source,
    toBranch: currentBranch,
    quantity: quantity,
    note: note,
    requestedBy: requestedBy,
    transferredBy: '',
    receivedBy: '',
    requestedAt: now,
    dispatchedAt: '',
    receivedAt: ''
  });
  addEvent('transfer', 'Stock requested: ' + product.name,
    quantity + ' units requested from ' + source + ' by ' + requestedBy + (note ? ' · ' + note : ''), currentBranch);
  if (await saveData()) {
    document.getElementById('transfer-request-form').reset();
    renderTransferPage();
    message.textContent = 'Request saved as pending. The source branch can dispatch it from Transfer tracking.';
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

window.addEventListener('branchchange', renderTransferPage);
window.addEventListener('recordschange', renderTransferPage);
renderTransferPage();
