let selectedCategory = 'All';
const productModal = document.getElementById('product-modal');
const productForm = document.getElementById('product-form');
const inventoryBranchSelect = document.getElementById('inventory-branch-select');

function fillInventoryBranches(preferredBranch) {
  const selectedBranch = preferredBranch || inventoryBranchSelect.value || currentBranch;
  const accessibleBranches = getAccessibleBranches();
  inventoryBranchSelect.innerHTML = accessibleBranches.length ?
    accessibleBranches.map(function (branch) {
      return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
    }).join('') : '<option value="">No branches available</option>';
  inventoryBranchSelect.value = accessibleBranches.includes(selectedBranch) ?
    selectedBranch : (accessibleBranches[0] || '');
  inventoryBranchSelect.disabled = accessibleBranches.length === 0 || isBranchScopedRole(currentUser.role);
  document.getElementById('add-product-button').hidden = currentUser.role !== 'admin';
  document.getElementById('empty-add-product').hidden = currentUser.role !== 'admin';
}

function getStockStatus(product, branchName) {
  const quantity = currentQuantity(product, branchName);
  if (quantity <= 0) return { text: 'Out of stock', className: 'status-out' };
  if (quantity <= Number(product.reorder)) return { text: 'Low stock', className: 'status-low' };
  return { text: 'In stock', className: 'status-ok' };
}

function renderInventory() {
  const displayedBranch = inventoryBranchSelect.value || currentBranch;
  const search = document.getElementById('inventory-search').value.trim().toLowerCase();
  const stockFilter = document.getElementById('stock-filter').value;
  const categories = ['All'].concat(getCategories());
  if (!categories.includes(selectedCategory)) selectedCategory = 'All';
  document.getElementById('category-list').innerHTML = categories.map(function (category) {
    return '<button class="category-button ' + (selectedCategory === category ? 'selected' : '') +
      '" data-category="' + escapeHtml(category) + '">' + escapeHtml(category) + '</button>';
  }).join('');

  const products = data.products.filter(function (product) {
    const status = getStockStatus(product, displayedBranch);
    const specificationText = Object.keys(product.specifications || {}).map(function (field) {
      return product.specifications[field];
    }).join(' ').toLowerCase();
    const matchesText = product.name.toLowerCase().includes(search) ||
      product.category.toLowerCase().includes(search) ||
      (product.condition || 'Brand New').toLowerCase().includes(search) ||
      specificationText.includes(search);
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
    const status = getStockStatus(product, displayedBranch);
    const specificationLabels = {
      brand: 'Brand',
      model: 'Model',
      variant: 'Variant',
      ram: 'RAM',
      color: 'Color'
    };
    const specificationRows = Object.keys(specificationLabels).filter(function (field) {
      return product.specifications && product.specifications[field];
    }).map(function (field) {
      return '<div><dt>' + specificationLabels[field] + '</dt><dd>' +
        escapeHtml(product.specifications[field]) + '</dd></div>';
    }).join('');
    const actions = currentUser.role === 'admin' ?
      '<span class="row-actions"><button class="action-button" data-action="edit" data-id="' +
      escapeHtml(product.id) + '">Edit / stock</button><button class="action-button action-delete" data-action="delete" data-id="' +
      escapeHtml(product.id) + '">Delete</button></span>' : '<span class="muted">View only</span>';
    const conditionAndRegion = (product.condition || 'Brand New') +
      (product.regionCode ? ' · ' : '');
    return '<tr><td><div class="table-product"><span class="product-tile">◇</span><div class="product-summary"><strong>' +
      escapeHtml(product.name) + '</strong><div class="muted"><small>' + escapeHtml(conditionAndRegion) +
      (product.regionCode ? productRegionMarkup(product.regionCode) : '') + '</small></div>' + (specificationRows ?
      '<details class="product-specifications"><summary>View specifications</summary><dl>' +
      specificationRows + '</dl></details>' : '') +
      '</div></div></td><td>' + escapeHtml(product.category) + '</td><td>' + money(product.price) + '</td><td>' +
      currentQuantity(product, displayedBranch) + '</td><td><span class="status-pill ' + status.className + '">' + status.text +
      '</span></td><td>' + actions + '</td></tr>';
  }).join('');
  empty.hidden = data.products.length > 0;
  table.hidden = products.length === 0;
  if (data.products.length > 0 && products.length === 0) {
    body.innerHTML = '<tr><td colspan="6" class="empty-inline">No products match these filters.</td></tr>';
    table.hidden = false;
  }
}

function openProductModal(product) {
  if (currentUser.role !== 'admin') return;
  if (!currentBranch) {
    openBranchModal();
    return;
  }
  productForm.reset();
  const regionSelect = document.getElementById('product-region-code');
  document.getElementById('product-region-preview').innerHTML = '';
  regionSelect.innerHTML = '<option value="">No region code</option>' + PRODUCT_REGIONS.map(function (item) {
    return '<option value="' + escapeHtml(item.code) + '">' + escapeHtml(item.code + ' — ' + item.region) + '</option>';
  }).join('');
  document.getElementById('product-message').textContent = '';
  document.getElementById('edit-product-id').value = product ? product.id : '';
  document.getElementById('product-modal-title').textContent = product ? 'Edit product and stock' : 'Add product';
  document.getElementById('save-product').textContent = product ? 'Save changes' : 'Save product';
  document.getElementById('product-stock-add-prompt').hidden = Boolean(product);
  document.getElementById('product-stock-edit-prompt').hidden = !product;
  const stockBranch = product ? inventoryBranchSelect.value : currentBranch;
  document.getElementById('product-stock').value = product ? currentQuantity(product, stockBranch) : 0;
  if (product) document.getElementById('inventory-stock-branch').textContent = stockBranch;
  if (product) {
    document.getElementById('product-name').value = product.name;
    document.getElementById('product-category').value = product.category;
    regionSelect.value = product.regionCode || '';
    document.getElementById('product-region-preview').innerHTML = productRegionMarkup(product.regionCode);
    const condition = product.condition || 'Brand New';
    const conditionPrices = product.conditionPrices || {};
    document.getElementById('product-condition').value = condition;
    document.getElementById('product-price').value =
      Number(conditionPrices[condition] ?? product.price ?? 0).toFixed(2);
    document.getElementById('product-reorder').value = product.reorder;
    const specifications = product.specifications || {};
    document.getElementById('product-brand').value = specifications.brand || '';
    document.getElementById('product-model').value = specifications.model || '';
    document.getElementById('product-variant').value = specifications.variant || '';
    document.getElementById('product-ram').value = specifications.ram || '';
    document.getElementById('product-color').value = specifications.color || '';
  }
  productModal.hidden = false;
  document.getElementById('product-name').focus();
}

function closeProductModal() {
  productModal.hidden = true;
}

document.getElementById('add-product-button').addEventListener('click', function () {
  openProductModal(null);
});

document.getElementById('product-region-code').addEventListener('change', function () {
  document.getElementById('product-region-preview').innerHTML = productRegionMarkup(this.value);
});
document.getElementById('empty-add-product').addEventListener('click', function () {
  openProductModal(null);
});
document.getElementById('close-product-modal').addEventListener('click', closeProductModal);
document.getElementById('cancel-product').addEventListener('click', closeProductModal);
productModal.addEventListener('click', function (event) {
  if (event.target === productModal) closeProductModal();
});
document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && !productModal.hidden) closeProductModal();
});

productForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (currentUser.role !== 'admin') return;
  if (!currentBranch) {
    document.getElementById('product-message').textContent = 'Add your actual branch location first.';
    return;
  }
  const editId = document.getElementById('edit-product-id').value;
  const name = document.getElementById('product-name').value.trim();
  const category = document.getElementById('product-category').value.trim();
  const regionCode = document.getElementById('product-region-code').value;
  const condition = document.getElementById('product-condition').value;
  const price = Number(document.getElementById('product-price').value);
  const conditionPrices = {};
  const reorder = Number(document.getElementById('product-reorder').value);
  const stockQuantity = Number(document.getElementById('product-stock').value);
  const message = document.getElementById('product-message');
  if (!Number.isFinite(price) || price < 0) {
    message.textContent = 'Enter a valid non-negative unit price.';
    return;
  }
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    message.textContent = 'Stock must be a whole number of 0 or more.';
    return;
  }
  const specifications = {
    brand: document.getElementById('product-brand').value.trim(),
    model: document.getElementById('product-model').value.trim(),
    variant: document.getElementById('product-variant').value.trim(),
    ram: document.getElementById('product-ram').value.trim(),
    color: document.getElementById('product-color').value.trim()
  };
  let product;
  if (editId) {
    product = data.products.find(function (item) { return item.id === editId; });
    if (!product) {
      message.textContent = 'This product could not be found.';
      return;
    }
    const stockBranch = inventoryBranchSelect.value || currentBranch;
    const oldQuantity = currentQuantity(product, stockBranch);
    Object.assign(conditionPrices, product.conditionPrices || {});
    conditionPrices[condition] = price;
    product.name = name;
    product.category = category;
    product.regionCode = regionCode;
    product.condition = condition;
    product.conditionPrices = conditionPrices;
    product.price = price;
    product.reorder = reorder;
    product.specifications = specifications;
    product.stock[stockBranch] = stockQuantity;
    addEvent('product', 'Product updated: ' + name, 'Product details were edited.', currentBranch);
    if (oldQuantity !== stockQuantity) {
      addEvent('stock', 'Stock adjusted: ' + name, oldQuantity + ' → ' + stockQuantity + ' units.', stockBranch);
    }
  } else {
    const stock = {};
    branches.forEach(function (branch) { stock[branch] = 0; });
    stock[currentBranch] = stockQuantity;
    conditionPrices['Brand New'] = price;
    conditionPrices.Refurbished = price;
    conditionPrices.Secondhand = price;
    product = {
      id: makeId(),
      name: name,
      category: category,
      regionCode: regionCode,
      condition: condition,
      conditionPrices: conditionPrices,
      price: price,
      reorder: reorder,
      specifications: specifications,
      stock: stock
    };
    data.products.push(product);
    addEvent('product', 'Product added: ' + name, 'Starting stock: ' + stock[currentBranch] + ' units.', currentBranch);
  }
  if (await saveData()) {
    closeProductModal();
    fillSharedControls();
    renderInventory();
    window.dispatchEvent(new Event('recordschange'));
  }
});

document.getElementById('inventory-body').addEventListener('click', async function (event) {
  const button = event.target.closest('button[data-action]');
  if (!button || currentUser.role !== 'admin') return;
  const product = data.products.find(function (item) { return item.id === button.dataset.id; });
  if (!product) return;
  if (button.dataset.action === 'edit') openProductModal(product);
  if (button.dataset.action === 'delete' && confirm('Delete ' + product.name + '? Past sales stay in history.')) {
    data.products = data.products.filter(function (item) { return item.id !== product.id; });
    addEvent('delete', 'Product deleted: ' + product.name, 'Product removed from the catalog.', currentBranch);
    if (await saveData()) {
      fillSharedControls();
      renderInventory();
      window.dispatchEvent(new Event('recordschange'));
    }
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
inventoryBranchSelect.addEventListener('change', renderInventory);
window.addEventListener('branchchange', function () {
  fillInventoryBranches(currentBranch);
  renderInventory();
});
window.addEventListener('recordschange', function () {
  fillInventoryBranches();
  renderInventory();
});
fillInventoryBranches();
renderInventory();
