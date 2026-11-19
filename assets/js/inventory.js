let selectedCategory = 'All';
const productModal = document.getElementById('product-modal');
const productForm = document.getElementById('product-form');
const stockModal = document.getElementById('stock-modal');
const stockForm = document.getElementById('stock-form');

function getStockStatus(product) {
  const quantity = currentQuantity(product);
  if (quantity <= 0) return { text: 'Out of stock', className: 'status-out' };
  if (quantity <= Number(product.reorder)) return { text: 'Low stock', className: 'status-low' };
  return { text: 'In stock', className: 'status-ok' };
}

function renderInventory() {
  const search = document.getElementById('inventory-search').value.trim().toLowerCase();
  const stockFilter = document.getElementById('stock-filter').value;
  const categories = ['All'].concat(getCategories());
  if (!categories.includes(selectedCategory)) selectedCategory = 'All';
  document.getElementById('category-list').innerHTML = categories.map(function (category) {
    return '<button class="category-button ' + (selectedCategory === category ? 'selected' : '') +
      '" data-category="' + escapeHtml(category) + '">' + escapeHtml(category) + '</button>';
  }).join('');

  const products = data.products.filter(function (product) {
    const status = getStockStatus(product);
    const matchesText = product.name.toLowerCase().includes(search) || product.category.toLowerCase().includes(search);
    const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
    const matchesStock = stockFilter === 'all' ||
      (stockFilter === 'low' && status.text === 'Low stock') ||
      (stockFilter === 'in' && status.text === 'In stock') ||
      (stockFilter === 'out' && status.text === 'Out of stock');
    return matchesText && matchesCategory && matchesStock;
  });

  document.getElementById('inventory-count').textContent = products.length;
  const body = document.getElementById('inventory-body');
  const table = document.getElementById('inventory-table');
  const empty = document.getElementById('inventory-empty');
  body.innerHTML = products.map(function (product) {
    const status = getStockStatus(product);
    return '<tr><td><span class="table-product"><span class="product-tile">◇</span>' + escapeHtml(product.name) +
      '</span></td><td>' + escapeHtml(product.category) + '</td><td>' + money(product.price) + '</td><td>' +
      currentQuantity(product) + '</td><td><span class="status-pill ' + status.className + '">' + status.text +
      '</span></td><td><span class="row-actions"><button class="action-button" data-action="edit" data-id="' +
      product.id + '">Edit</button><button class="action-button" data-action="stock" data-id="' + product.id +
      '">Adjust</button><button class="action-button action-delete" data-action="delete" data-id="' +
      product.id + '">Delete</button></span></td></tr>';
  }).join('');
  empty.hidden = data.products.length > 0;
  table.hidden = products.length === 0;
  if (data.products.length > 0 && products.length === 0) {
    body.innerHTML = '<tr><td colspan="6" class="empty-inline">No products match these filters.</td></tr>';
    table.hidden = false;
  }
}

function openProductModal(product) {
  if (!currentBranch) {
    openBranchModal();
    return;
  }
  productForm.reset();
  document.getElementById('product-message').textContent = '';
  document.getElementById('edit-product-id').value = product ? product.id : '';
  document.getElementById('product-modal-title').textContent = product ? 'Edit product' : 'Add product';
  document.getElementById('save-product').textContent = product ? 'Save changes' : 'Save product';
  document.getElementById('initial-stock-label').hidden = Boolean(product);
  document.getElementById('product-edit-help').hidden = !product;
  if (product) {
    document.getElementById('product-name').value = product.name;
    document.getElementById('product-category').value = product.category;
    document.getElementById('product-price').value = product.price;
    document.getElementById('product-reorder').value = product.reorder;
  } else {
    document.getElementById('product-stock').value = 0;
  }
  productModal.hidden = false;
  document.getElementById('product-name').focus();
}

function closeProductModal() {
  productModal.hidden = true;
}

function openStockModal(product) {
  stockForm.reset();
  document.getElementById('stock-product-id').value = product.id;
  document.getElementById('stock-product-name').textContent = product.name;
  document.getElementById('stock-branch-name').textContent = currentBranch;
  document.getElementById('stock-quantity').value = currentQuantity(product);
  document.getElementById('stock-message').textContent = '';
  stockModal.hidden = false;
}

function closeStockModal() {
  stockModal.hidden = true;
}

document.getElementById('add-product-button').addEventListener('click', function () {
  openProductModal(null);
});
document.getElementById('empty-add-product').addEventListener('click', function () {
  openProductModal(null);
});
document.getElementById('close-product-modal').addEventListener('click', closeProductModal);
document.getElementById('cancel-product').addEventListener('click', closeProductModal);
productModal.addEventListener('click', function (event) {
  if (event.target === productModal) closeProductModal();
});
document.getElementById('close-stock-modal').addEventListener('click', closeStockModal);
document.getElementById('cancel-stock').addEventListener('click', closeStockModal);
stockModal.addEventListener('click', function (event) {
  if (event.target === stockModal) closeStockModal();
});
document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && !productModal.hidden) closeProductModal();
  if (event.key === 'Escape' && !stockModal.hidden) closeStockModal();
});

productForm.addEventListener('submit', function (event) {
  event.preventDefault();
  if (!currentBranch) {
    document.getElementById('product-message').textContent = 'Add your actual branch location first.';
    return;
  }
  const editId = document.getElementById('edit-product-id').value;
  const name = document.getElementById('product-name').value.trim();
  const category = document.getElementById('product-category').value.trim();
  const price = Number(document.getElementById('product-price').value);
  const reorder = Number(document.getElementById('product-reorder').value);
  let product;
  if (editId) {
    product = data.products.find(function (item) { return item.id === editId; });
    if (!product) return;
    product.name = name;
    product.category = category;
    product.price = price;
    product.reorder = reorder;
    addEvent('product', 'Product updated: ' + name, 'Product details were edited.', currentBranch);
  } else {
    const stock = {};
    branches.forEach(function (branch) { stock[branch] = 0; });
    stock[currentBranch] = Number(document.getElementById('product-stock').value);
    product = { id: makeId(), name: name, category: category, price: price, reorder: reorder, stock: stock };
    data.products.push(product);
    addEvent('product', 'Product added: ' + name, 'Starting stock: ' + stock[currentBranch] + ' units.', currentBranch);
  }
  if (saveData()) {
    closeProductModal();
    fillSharedControls();
    renderInventory();
    window.dispatchEvent(new Event('recordschange'));
  }
});

document.getElementById('inventory-body').addEventListener('click', function (event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const product = data.products.find(function (item) { return item.id === button.dataset.id; });
  if (!product) return;
  if (button.dataset.action === 'edit') openProductModal(product);
  if (button.dataset.action === 'stock') openStockModal(product);
  if (button.dataset.action === 'delete' && confirm('Delete ' + product.name + '? Past sales stay in history.')) {
    data.products = data.products.filter(function (item) { return item.id !== product.id; });
    addEvent('delete', 'Product deleted: ' + product.name, 'Product removed from the catalog.', currentBranch);
    if (saveData()) {
      fillSharedControls();
      renderInventory();
      window.dispatchEvent(new Event('recordschange'));
    }
  }
});

stockForm.addEventListener('submit', function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('stock-product-id').value;
  });
  const quantity = Number(document.getElementById('stock-quantity').value);
  const message = document.getElementById('stock-message');
  if (!product) {
    message.textContent = 'This product could not be found.';
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 0) {
    message.textContent = 'Quantity must be a whole number of 0 or more.';
    return;
  }
  const oldQuantity = currentQuantity(product);
  product.stock[currentBranch] = quantity;
  addEvent('stock', 'Stock adjusted: ' + product.name, oldQuantity + ' → ' + quantity + ' units.', currentBranch);
  if (saveData()) {
    closeStockModal();
    renderInventory();
    window.dispatchEvent(new Event('recordschange'));
  }
});

document.getElementById('category-list').addEventListener('click', function (event) {
  const button = event.target.closest('[data-category]');
  if (!button) return;
  selectedCategory = button.dataset.category;
  renderInventory();
});
document.getElementById('inventory-search').addEventListener('input', renderInventory);
document.getElementById('stock-filter').addEventListener('change', renderInventory);
window.addEventListener('branchchange', renderInventory);
window.addEventListener('recordschange', renderInventory);
renderInventory();
