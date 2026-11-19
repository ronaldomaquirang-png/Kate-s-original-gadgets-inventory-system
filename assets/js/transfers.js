function fillTransferProducts() {
  const select = document.getElementById('transfer-product');
  select.innerHTML = '<option value="">Select a product</option>' + data.products.map(function (product) {
    return '<option value="' + product.id + '">' + escapeHtml(product.name) +
      ' (' + currentQuantity(product) + ' on hand)</option>';
  }).join('');
}

function renderTransferPage() {
  document.getElementById('transfer-from').value = currentBranch;
  fillTransferProducts();
}

document.getElementById('transfer-form').addEventListener('submit', function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('transfer-product').value;
  });
  const destination = document.getElementById('transfer-to').value;
  const quantity = Number(document.getElementById('transfer-quantity').value);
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
  product.stock[currentBranch] -= quantity;
  product.stock[destination] = Number(product.stock[destination] || 0) + quantity;
  const note = document.getElementById('transfer-note').value.trim();
  const detail = quantity + ' units moved from ' + currentBranch + ' to ' + destination + (note ? ' · ' + note : '');
  addEvent('transfer', 'Stock transferred: ' + product.name, detail, currentBranch);
  data.events.unshift({
    id: makeId(),
    type: 'transfer',
    title: 'Stock received: ' + product.name,
    detail: quantity + ' units received from ' + currentBranch + (note ? ' · ' + note : ''),
    branch: destination,
    date: new Date().toISOString()
  });
  if (saveData()) {
    document.getElementById('transfer-form').reset();
    renderTransferPage();
    message.textContent = 'Transfer saved in this browser.';
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

window.addEventListener('branchchange', renderTransferPage);
window.addEventListener('recordschange', renderTransferPage);
renderTransferPage();
