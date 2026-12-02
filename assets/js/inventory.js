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
  const available = (!product.usesImei || recordImeis(product).length > 0) &&
    currentQuantity(product, branchName) > 0;
  return available ? { text: 'In stock', className: 'status-ok' } :
    { text: 'Out of stock', className: 'status-out' };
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
    formatImeis(product).includes(search) ||
      conditionLabel(product.condition).toLowerCase().includes(search) ||
      specificationText.includes(search);
    const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
    const matchesStock = stockFilter === 'all' ||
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
      variant: 'Storage (ROM)',
      ram: 'RAM',
      color: 'Color',
      countryOfOrigin: 'Country of origin',
      other: 'Other details'
    };
    const specificationRows = Object.keys(specificationLabels).filter(function (field) {
      return product.specifications && product.specifications[field];
    }).map(function (field) {
      return '<div><dt>' + specificationLabels[field] + '</dt><dd>' +
        escapeHtml(product.specifications[field]) + '</dd></div>';
    }).join('');
    const actions = currentUser.role === 'admin' ?
      '<span class="row-actions"><button class="action-button" data-action="edit" data-id="' +
      escapeHtml(product.id) + '">Edit product</button><button class="action-button action-delete" data-action="delete" data-id="' +
      escapeHtml(product.id) + '">Delete</button></span>' : '<span class="muted">View only</span>';
    const conditionAndRegion = conditionLabel(product.condition) +
      (product.regionCode ? ' · ' : '');
    return '<tr><td><div class="table-product"><span class="product-tile">◇</span><div class="product-summary"><strong>' +
      escapeHtml(product.name) + '</strong><div class="muted"><small>' + escapeHtml(conditionAndRegion) +
      (product.regionCode ? productRegionMarkup(product.regionCode) : '') + '</small></div>' + (specificationRows ?
      '<details class="product-specifications"><summary>View specifications</summary><dl>' +
      specificationRows + '</dl></details>' : '') +
      '</div></div></td><td>' + escapeHtml(product.category) + '</td><td>' +
      escapeHtml(product.usesImei ? (formatImeis(product) || 'IMEI needed') : productIdentifierText(product)) +
      '</td><td>' + money(product.price) + '</td><td>' + currentQuantity(product, displayedBranch) +
      '</td><td><span class="status-pill ' + status.className + '">' + status.text +
      '</span></td><td>' + actions + '</td></tr>';
  }).join('');
  empty.hidden = data.products.length > 0;
  table.hidden = products.length === 0;
  if (data.products.length > 0 && products.length === 0) {
    body.innerHTML = '<tr><td colspan="7" class="empty-inline">No products match these filters.</td></tr>';
    table.hidden = false;
  }
}

function findCatalogValue(values, value) {
  const normalized = value.trim().toLocaleLowerCase();
  return values.find(function (item) { return item.toLocaleLowerCase() === normalized; }) || value.trim();
}

function addCatalogValue(values, value) {
  const item = value.trim();
  if (item && !values.some(function (existing) {
    return existing.toLocaleLowerCase() === item.toLocaleLowerCase();
  })) values.push(item);
  return values;
}

function fillCatalogOptions(id, values) {
  document.getElementById(id).innerHTML = values.map(function (value) {
    return '<option value="' + escapeHtml(value) + '"></option>';
  }).join('');
}

function fillProductBranches(selectedBranch) {
  const branchSelect = document.getElementById('product-branch');
  const accessibleBranches = getAccessibleBranches();
  branchSelect.innerHTML = '<option value="">Choose a branch</option>' + accessibleBranches.map(function (branch) {
    return '<option value="' + escapeHtml(branch) + '">' + escapeHtml(branch) + '</option>';
  }).join('');
  branchSelect.value = selectedBranch || '';
}

function productBranch(product) {
  if (product && product.registeredBranch) return product.registeredBranch;
  if (product) {
    return branches.find(function (branch) { return currentQuantity(product, branch) === 1; }) || currentBranch;
  }
  return currentBranch;
}

function openProductModal(product) {
  if (currentUser.role !== 'admin') return;
  if (!currentBranch) {
    openBranchModal();
    return;
  }
  productForm.reset();
  fillCatalogOptions('product-categories', getCategories());
  fillCatalogOptions('product-brands', getBrands());
  fillProductBranches(productBranch(product));
  document.getElementById('product-message').textContent = '';
  document.getElementById('edit-product-id').value = product ? product.id : '';
  document.getElementById('product-modal-title').textContent = product ? 'Edit product' : 'Add product';
  document.getElementById('save-product').textContent = product ? 'Save changes' : 'Register product';
  document.getElementById('product-branch').disabled = Boolean(product);
  const imeiInputs = [
    document.getElementById('product-imei-1'),
    document.getElementById('product-imei-2')
  ];
  const existingImeis = product ? recordImeis(product) : [];
  imeiInputs.forEach(function (input, index) {
    input.readOnly = Boolean(product && existingImeis.length > 0);
    input.value = existingImeis[index] || '';
  });
  if (product) {
    document.getElementById('product-name').value = product.name;
    document.getElementById('product-category').value = product.category;
    document.getElementById('product-condition').value = product.condition || 'Brand New';
    const conditionPrices = product.conditionPrices || {};
    document.getElementById('product-price').value =
      Number(conditionPrices[product.condition || 'Brand New'] ?? product.price ?? 0).toFixed(2);
    const specifications = product.specifications || {};
    document.getElementById('product-brand').value = specifications.brand || '';
    document.getElementById('product-model').value = specifications.model || '';
    document.getElementById('product-variant').value = specifications.variant || '';
    document.getElementById('product-ram').value = specifications.ram || '';
    document.getElementById('product-color').value = specifications.color || '';
    document.getElementById('product-country-origin').value = specifications.countryOfOrigin || '';
  }
  productModal.hidden = false;
  document.getElementById('product-category').focus();
}

function closeProductModal() {
  productModal.hidden = true;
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
document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && !productModal.hidden) closeProductModal();
});

productForm.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (currentUser.role !== 'admin') return;
  const editId = document.getElementById('edit-product-id').value;
  const category = findCatalogValue(getCategories(), document.getElementById('product-category').value);
  const brand = findCatalogValue(getBrands(), document.getElementById('product-brand').value);
  const model = document.getElementById('product-model').value.trim();
  const storage = document.getElementById('product-variant').value.trim();
  const color = document.getElementById('product-color').value.trim();
  const countryOfOrigin = document.getElementById('product-country-origin').value.trim();
  const existingProduct = editId ? data.products.find(function (item) { return item.id === editId; }) : null;
  const condition = document.getElementById('product-condition').value;
  const price = Number(document.getElementById('product-price').value);
  const branchName = document.getElementById('product-branch').value;
  const imeis = [
    document.getElementById('product-imei-1').value.trim(),
    document.getElementById('product-imei-2').value.trim()
  ].filter(Boolean);
  const message = document.getElementById('product-message');
  message.className = 'form-message';
  if (editId && !existingProduct) {
    message.textContent = 'This product could not be found.';
    return;
  }
  if (!category || !brand || !model || !color || !countryOfOrigin) {
    message.textContent = 'Complete all required product details before saving.';
    return;
  }
  if (!getAccessibleBranches().includes(branchName)) {
    message.textContent = 'Choose a valid branch for this device.';
    return;
  }
  if (!imeisAreValid(imeis)) {
    message.textContent = 'Enter one or two different 15-digit IMEIs.';
    return;
  }
  if (data.products.some(function (item) {
    return item.id !== editId && recordImeis(item).some(function (imei) { return imeis.includes(imei); });
  })) {
    message.textContent = 'One of those IMEIs is already registered.';
    return;
  }
  if (!Number.isFinite(price) || price < 0) {
    message.textContent = 'Enter a valid non-negative selling price in Philippine pesos.';
    return;
  }
  const name = [brand, model, storage].filter(Boolean).join(' ').slice(0, 120);
  const specifications = {
    brand: brand,
    model: model,
    variant: storage,
    ram: document.getElementById('product-ram').value.trim(),
    color: color,
    countryOfOrigin: countryOfOrigin,
    other: existingProduct && existingProduct.specifications ?
      existingProduct.specifications.other || '' : ''
  };
  if (!window.confirm((editId ? 'Save these product changes?' : 'Register this device in ' + branchName + '?') +
      '\n\n' + name + '\nSelling price: ' + money(price))) return;
  data.categories = addCatalogValue(Array.isArray(data.categories) ? data.categories : [], category);
  data.brands = addCatalogValue(Array.isArray(data.brands) ? data.brands : [], brand);
  let product;
  if (editId) {
    product = existingProduct;
    const hadImei = recordImeis(product).length > 0;
    const conditionPrices = Object.assign({}, product.conditionPrices || {});
    conditionPrices[condition] = price;
    product.name = name;
    product.category = category;
    product.condition = condition;
    product.conditionPrices = conditionPrices;
    product.price = price;
    product.reorder = 0;
    product.specifications = specifications;
    if (!hadImei) {
      product.imeis = imeis;
      product.usesImei = true;
      delete product.imei;
      product.stock = {};
      branches.forEach(function (branch) { product.stock[branch] = 0; });
      product.stock[branchName] = 1;
      product.registeredBranch = branchName;
    }
    product.modifiedBy = currentUser.displayName;
    product.modifiedAt = new Date().toISOString();
    addEvent('product', 'Product updated: ' + name,
      'Product details were updated by User ' + currentUser.displayName + '.',
      product.registeredBranch || branchName);
  } else {
    const stock = {};
    branches.forEach(function (branch) { stock[branch] = 0; });
    stock[branchName] = 1;
    const conditionPrices = { 'Brand New': price, Secondhand: price };
    product = {
      id: makeId(),
      name: name,
      category: category,
      imeis: imeis,
      usesImei: true,
      registeredBranch: branchName,
      registeredBy: currentUser.displayName,
      registeredAt: new Date().toISOString(),
      modifiedBy: '',
      modifiedAt: '',
      condition: condition,
      conditionPrices: conditionPrices,
      price: price,
      reorder: 0,
      specifications: specifications,
      stock: stock
    };
    data.products.push(product);
    addEvent('product', 'Product registered: ' + name,
      'IMEI(s) ' + imeis.join(', ') + ' · ' +
      'registered by User ' + currentUser.displayName + '.', branchName);
  }
  if (await saveData()) {
    closeProductModal();
    fillSharedControls();
    fillCatalogOptions('product-categories', getCategories());
    fillCatalogOptions('product-brands', getBrands());
    renderInventory();
    const notice = document.getElementById('inventory-notice');
    notice.textContent = editId ? 'Product changes saved.' : 'Product registered successfully.';
    notice.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  } else {
    message.textContent = 'The product could not be saved. Check the error message and try again.';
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
    addEvent('delete', 'Phone deleted: ' + product.name, 'Phone removed from the inventory.', currentBranch);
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
