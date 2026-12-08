function getVisibleTransfers() {
  return (data.transfers || []).filter(function (transfer) {
    return transfer.fromBranch === currentBranch || transfer.toBranch === currentBranch;
  });
}

function renderTransferRows(transfers, includeAction) {
  return transfers.map(function (transfer) {
    const product = data.products.find(function (item) { return item.id === transfer.productId; });
    const canTrackProduct = product && (!product.usesImei || recordImeis(product).length > 0);
    let action = '<span class="muted">—</span>';
    if (!canTrackProduct) {
      action = '<span class="muted">Legacy quantity record</span>';
    } else if (includeAction === 'dispatch' && transfer.fromBranch === currentBranch) {
      action = '<span class="transfer-action"><input type="text" data-staff-for="dispatch" aria-label="Transferred by" maxlength="80" placeholder="Transferred by">' +
        '<button class="action-button" type="button" data-action="dispatch" data-id="' + escapeHtml(transfer.id) +
        '">Dispatch</button></span>';
    } else if (includeAction === 'dispatch') {
      action = '<span class="muted">Awaiting source branch</span>';
    } else if (includeAction === 'receive' && transfer.toBranch === currentBranch) {
      action = '<span class="transfer-action"><input type="text" data-staff-for="receive" aria-label="Received by" maxlength="80" placeholder="Received by">' +
        '<button class="action-button" type="button" data-action="receive" data-id="' + escapeHtml(transfer.id) +
        '">Confirm receipt</button></span>';
    } else if (includeAction === 'receive') {
      action = '<span class="muted">In transit to ' + escapeHtml(transfer.toBranch) + '</span>';
    }

    const person = includeAction === 'dispatch' ? transfer.requestedBy : transfer.transferredBy;
    const eventDate = includeAction === 'receive' ? transfer.dispatchedAt : transfer.requestedAt;
    const syncStatus = syncStatusFor(transfer);
    const syncBadge = syncStatus ? '<span class="status-pill ' +
      (syncStatus === 'Pending' ? 'status-low' : 'status-ok') + '">' + syncStatus + '</span>' : '';
    return '<tr><td>' + escapeHtml(transfer.fromBranch) + '</td><td>' + escapeHtml(transfer.toBranch) +
      '</td><td>' + escapeHtml(transfer.productName) + (transfer.note ? '<small class="transfer-note">' +
      escapeHtml(transfer.note) + '</small>' : '') + syncBadge + '</td><td>' +
      escapeHtml(formatImeis(transfer) || (canTrackProduct ? productIdentifierText(transfer) : 'Legacy quantity record')) +
      '</td><td>' + escapeHtml(person || '—') + '</td><td>' +
      (eventDate ? formatDate(eventDate) : '—') + '</td><td>' + action + '</td></tr>';
  }).join('');
}

function renderTrackingPage() {
  const transfers = getVisibleTransfers();
  const pending = transfers.filter(function (transfer) { return transfer.status === 'pending'; });
  const outgoing = transfers.filter(function (transfer) { return transfer.status === 'outgoing'; });
  const completed = transfers.filter(function (transfer) { return transfer.status === 'received'; });
  const receipts = (data.receipts || []).filter(function (receipt) { return receipt.branch === currentBranch; })
    .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });

  document.getElementById('pending-count').textContent = pending.length;
  document.getElementById('outgoing-count').textContent = outgoing.length;
  document.getElementById('completed-count').textContent = completed.length;
  document.getElementById('restock-count').textContent = receipts.length;

  document.getElementById('pending-transfers-body').innerHTML = renderTransferRows(pending, 'dispatch');
  document.getElementById('pending-transfers-table').hidden = pending.length === 0;
  document.getElementById('pending-empty').hidden = pending.length > 0;

  document.getElementById('outgoing-transfers-body').innerHTML = renderTransferRows(outgoing, 'receive');
  document.getElementById('outgoing-transfers-table').hidden = outgoing.length === 0;
  document.getElementById('outgoing-empty').hidden = outgoing.length > 0;

  document.getElementById('completed-transfers-body').innerHTML = completed.map(function (transfer) {
    const syncStatus = syncStatusFor(transfer);
    const syncBadge = syncStatus ? '<span class="status-pill ' +
      (syncStatus === 'Pending' ? 'status-low' : 'status-ok') + '">' + syncStatus + '</span>' : '';
    return '<tr class="received-transfer-row"><td>' + escapeHtml(transfer.fromBranch) + '</td><td>' + escapeHtml(transfer.toBranch) +
      '</td><td>' + escapeHtml(transfer.productName) + syncBadge + '</td><td>' +
      escapeHtml(formatImeis(transfer) || productIdentifierText(transfer)) +
      '</td><td>' + escapeHtml(transfer.receivedBy || '—') + '</td><td>' +
      (transfer.receivedAt ? formatDate(transfer.receivedAt) : '—') + '</td></tr>';
  }).join('');
  document.getElementById('completed-transfers-table').hidden = completed.length === 0;
  document.getElementById('completed-empty').hidden = completed.length > 0;

  const receiptProduct = document.getElementById('restock-product');
  const selectedProduct = receiptProduct.value;
  receiptProduct.innerHTML = '<option value="">Select a product model</option>' + data.products.map(function (product) {
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      ' · ' + escapeHtml(product.usesImei ? formatImeis(product) : 'Item ' + product.id.slice(-8)) + '</option>';
  }).join('');
  if (data.products.some(function (product) { return product.id === selectedProduct; })) {
    receiptProduct.value = selectedProduct;
  }
  updateRestockIdentifierFields();

  document.getElementById('restock-body').innerHTML = receipts.map(function (receipt) {
    const syncStatus = syncStatusFor(receipt);
    const syncBadge = syncStatus ? '<span class="status-pill ' +
      (syncStatus === 'Pending' ? 'status-low' : 'status-ok') + '">' + syncStatus + '</span>' : '';
    return '<tr><td>' + formatDate(receipt.date) + syncBadge + '</td><td>' + escapeHtml(receipt.productName) +
      '</td><td>' + escapeHtml(formatImeis(receipt) || productIdentifierText(receipt)) + '</td><td>' +
      escapeHtml(receipt.supplier) + '</td><td>' + escapeHtml(receipt.receivedBy) +
      '</td><td>' + escapeHtml(receipt.note || '—') + '</td></tr>';
  }).join('');
  document.getElementById('restock-table').hidden = receipts.length === 0;
  document.getElementById('restock-empty').hidden = receipts.length > 0;
  fillActorFields();
  document.querySelectorAll('[data-staff-for="dispatch"]').forEach(function (field) {
    if (isBranchScopedRole(currentUser.role)) {
      field.value = currentUser.displayName;
      field.readOnly = true;
    }
  });
  document.querySelectorAll('[data-staff-for="receive"]').forEach(function (field) {
    if (isBranchScopedRole(currentUser.role)) {
      field.value = currentUser.displayName;
      field.readOnly = true;
    }
  });
}

function updateRestockIdentifierFields() {
  const template = data.products.find(function (item) {
    return item.id === document.getElementById('restock-product').value;
  });
  const usesImei = Boolean(template && template.usesImei);
  document.getElementById('restock-uses-imei').checked = usesImei;
  document.getElementById('restock-imei-fields').hidden = !usesImei;
  document.getElementById('restock-imei-1').required = usesImei;
  if (!usesImei) {
    document.getElementById('restock-imei-1').value = '';
    document.getElementById('restock-imei-2').value = '';
  }
}

async function updateTransferStatus(id, action, staffName) {
  const transfer = (data.transfers || []).find(function (item) { return item.id === id; });
  const message = document.getElementById('tracking-message');
  message.className = 'form-message';
  if (!transfer) {
    message.textContent = 'This transfer could not be found.';
    return;
  }
  if (!staffName) {
    message.textContent = action === 'dispatch' ? 'Enter who is sending this transfer.' : 'Enter who received this transfer.';
    return;
  }

  const product = data.products.find(function (item) { return item.id === transfer.productId; });
  if (!product || (product.usesImei && !recordImeis(transfer).length) || !sameImeis(product, transfer)) {
    message.textContent = 'The product for this transfer could not be found.';
    return;
  }
  if (action === 'dispatch') {
    if (transfer.status !== 'pending' || transfer.fromBranch !== currentBranch) {
      message.textContent = 'Only the source branch can dispatch a pending request.';
      return;
    }
    if (currentQuantity(product, transfer.fromBranch) !== 1) {
      message.textContent = 'The requested product is not available at the source branch.';
      return;
    }
    product.stock[transfer.fromBranch] = 0;
    transfer.status = 'outgoing';
    transfer.transferredBy = staffName;
    transfer.dispatchedAt = new Date().toISOString();
    addEvent('transfer', 'Transfer dispatched: ' + transfer.productName,
      productIdentifierText(transfer) + ' sent to ' + transfer.toBranch + ' by ' + staffName, transfer.fromBranch);
  } else {
    if (transfer.status !== 'outgoing' || transfer.toBranch !== currentBranch) {
      message.textContent = 'Only the destination branch can receive an outgoing transfer.';
      return;
    }
    if (currentQuantity(product, transfer.toBranch) !== 0) {
      message.textContent = 'This product is already registered at the destination branch.';
      return;
    }
    product.stock[transfer.toBranch] = 1;
    transfer.status = 'received';
    transfer.receivedBy = staffName;
    transfer.receivedAt = new Date().toISOString();
    addEvent('transfer', 'Transfer received: ' + transfer.productName,
      productIdentifierText(transfer) + ' received from ' + transfer.fromBranch + ' by ' + staffName, transfer.toBranch);
  }

  if (await saveData()) {
    renderTrackingPage();
    message.textContent = saveConfirmation(
      action === 'dispatch' ? 'Phone marked as outgoing.' : 'Phone received and branch inventory updated.',
      action === 'dispatch' ? 'Phone marked outgoing in this browser.' : 'Phone receipt saved in this browser.'
    );
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
}

document.getElementById('pending-transfers-body').addEventListener('click', async function (event) {
  const button = event.target.closest('button[data-action="dispatch"]');
  if (!button) return;
  const staffName = button.closest('tr').querySelector('[data-staff-for="dispatch"]').value.trim();
  await updateTransferStatus(button.dataset.id, 'dispatch', staffName);
});

document.getElementById('outgoing-transfers-body').addEventListener('click', async function (event) {
  const button = event.target.closest('button[data-action="receive"]');
  if (!button) return;
  const staffName = button.closest('tr').querySelector('[data-staff-for="receive"]').value.trim();
  await updateTransferStatus(button.dataset.id, 'receive', staffName);
});

document.getElementById('restock-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  const template = data.products.find(function (item) {
    return item.id === document.getElementById('restock-product').value;
  });
  const imeis = [
    document.getElementById('restock-imei-1').value.trim(),
    document.getElementById('restock-imei-2').value.trim()
  ].filter(Boolean);
  const supplier = document.getElementById('restock-supplier').value.trim();
  const receivedBy = document.getElementById('restock-by').value.trim();
  const note = document.getElementById('restock-note').value.trim();
  const usesImei = Boolean(template && template.usesImei);
  const message = document.getElementById('restock-message');
  message.className = 'form-message';
  if (!currentBranch) { message.textContent = 'Add your actual branch location first.'; return; }
  if (!template) { message.textContent = 'Choose a product model first.'; return; }
  if (usesImei && !imeisAreValid(imeis)) { message.textContent = 'Enter one or two different 15-digit IMEIs.'; return; }
  if (!usesImei && imeis.length) { message.textContent = 'This product does not use IMEI identification.'; return; }
  if (usesImei && data.products.some(function (product) {
    return recordImeis(product).some(function (imei) { return imeis.includes(imei); });
  })) {
    message.textContent = 'One of those IMEIs is already registered.';
    return;
  }
  if (!supplier) { message.textContent = 'Enter the supplier or stock source.'; return; }
  if (!receivedBy) { message.textContent = 'Enter who received this product.'; return; }

  const now = new Date().toISOString();
  const product = JSON.parse(JSON.stringify(template));
  product.id = makeId();
  product.imeis = imeis;
  product.usesImei = usesImei;
  product.registeredBranch = currentBranch;
  product.registeredBy = currentUser.displayName;
  product.registeredAt = now;
  product.modifiedBy = '';
  product.modifiedAt = '';
  delete product.imei;
  product.stock = {};
  product.stock[currentBranch] = 1;
  data.products.push(product);
  data.receipts.unshift({
    id: makeId(),
    productId: product.id,
    templateProductId: template.id,
    productName: template.name,
    imeis: imeis,
    branch: currentBranch,
    quantity: 1,
    supplier: supplier,
    receivedBy: receivedBy,
    note: note,
    date: now
  });
  addEvent('stock', 'Supplier product received: ' + product.name,
    productIdentifierText(product) + ' received from ' + supplier + ' by ' + receivedBy +
      (note ? ' · ' + note : ''), currentBranch);
  if (await saveData()) {
    document.getElementById('restock-form').reset();
    renderTrackingPage();
    message.textContent = saveConfirmation(
      'Product restock recorded and added to branch inventory.',
      'Product restock saved in this browser.'
    );
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

document.getElementById('restock-product').addEventListener('change', updateRestockIdentifierFields);

window.addEventListener('branchchange', renderTrackingPage);
window.addEventListener('recordschange', renderTrackingPage);
renderTrackingPage();
