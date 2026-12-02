function fillSaleProducts() {
  const productSelect = document.getElementById('sale-product');
  const selectedProduct = productSelect.value;
  const selectedBranch = document.getElementById('sale-branch').value;
  productSelect.innerHTML = '<option value="">Select a product</option>' + data.products.map(function (product) {
    const region = productRegionForCode(product.regionCode);
    const regionLabel = region ? ' · ' + region.code : '';
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      regionLabel + ' (' + currentQuantity(product, selectedBranch) + ' on hand)</option>';
  }).join('');
  if (data.products.some(function (product) { return product.id === selectedProduct; })) {
    productSelect.value = selectedProduct;
  }
  updateSalePrice();
}

function updateSalePrice() {
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('sale-product').value;
  });
  const condition = product ? (product.condition || 'Brand New') : '';
  document.getElementById('sale-category').value = product ? product.category : '';
  document.getElementById('sale-condition').value = condition;
  const region = product ? productRegionForCode(product.regionCode) : null;
  document.getElementById('sale-region').innerHTML = region ? productRegionMarkup(region.code) : '';
  const conditionPrices = product && product.conditionPrices ? product.conditionPrices : null;
  const price = product ? Number(conditionPrices ? conditionPrices[condition] : product.price) : 0;
  document.getElementById('sale-price').value = product ? price.toFixed(2) : '';
  updateSaleTotal();
}

function updateSaleTotal() {
  const quantity = Number(document.getElementById('sale-quantity').value || 0);
  const price = Number(document.getElementById('sale-price').value || 0);
  document.getElementById('sale-total').textContent = money(quantity * price);
}

function renderSaleRecords() {
  const selectedBranch = document.getElementById('sale-branch').value;
  const sales = data.sales.filter(function (sale) {
    return sale.branch === selectedBranch;
  }).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
  document.getElementById('sale-records-branch').textContent = selectedBranch || 'Choose a branch';
  document.getElementById('sale-records-body').innerHTML = sales.map(function (sale) {
    return '<tr><td>' + new Date(sale.date).toLocaleString() + '</td><td>' + escapeHtml(sale.productName) +
      '</td><td>' + escapeHtml(sale.category) + '</td><td>' +
      productRegionMarkup(sale.productRegionCode) + '</td><td>' + escapeHtml(sale.soldBy || '—') +
      '</td><td>' + sale.quantity + '</td><td>' +
      money(sale.price) + '</td><td>' + money(sale.total) + '</td></tr>';
  }).join('');
  document.getElementById('sale-records-empty').hidden = sales.length > 0;
  document.getElementById('sale-records-table').hidden = sales.length === 0;
}

function setDefaultSaleDate() {
  const now = new Date();
  const localTime = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  document.getElementById('sale-date').value = localTime;
}

setInterval(setDefaultSaleDate, 30000);

document.getElementById('sale-product').addEventListener('change', updateSalePrice);
document.getElementById('sale-branch').addEventListener('change', function () {
  fillSaleProducts();
  renderSaleRecords();
});
document.getElementById('sale-quantity').addEventListener('input', updateSaleTotal);
document.getElementById('sale-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('sale-product').value;
  });
  const saleBranch = document.getElementById('sale-branch').value;
  const quantity = Number(document.getElementById('sale-quantity').value);
  const condition = product ? (product.condition || 'Brand New') : 'Brand New';
  const conditionPrices = product && product.conditionPrices ? product.conditionPrices : null;
  const price = product ? Number(conditionPrices ? conditionPrices[condition] : product.price) : 0;
  const date = new Date();
  const soldBy = document.getElementById('sale-sold-by').value.trim();
  const message = document.getElementById('sale-message');
  message.className = 'form-message';
  if (!getAccessibleBranches().includes(saleBranch)) { message.textContent = 'Choose a branch for this sale.'; return; }
  if (!product) { message.textContent = 'Choose a product first.'; return; }
  if (!soldBy) { message.textContent = 'Enter who made this sale.'; return; }
  if (!Number.isInteger(quantity) || quantity < 1) {
    message.textContent = 'Quantity must be a whole number above zero.';
    return;
  }
  if (quantity > currentQuantity(product, saleBranch)) {
    message.textContent = 'Not enough stock. ' + currentQuantity(product, saleBranch) + ' units are available at this branch.';
    return;
  }
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(date.getTime())) {
    message.textContent = 'Enter a valid price and date.';
    return;
  }
  const total = Number((quantity * price).toFixed(2));
  data.sales.unshift({
    id: makeId(),
    productId: product.id,
    productName: product.name,
    category: product.category,
    condition: condition,
    productRegionCode: product.regionCode || '',
    soldBy: soldBy,
    quantity: quantity,
    price: price,
    total: total,
    date: date.toISOString(),
    branch: saleBranch
  });
  product.stock[saleBranch] -= quantity;
  addEvent('sale', 'Sale recorded: ' + product.name, quantity + ' units · ' + money(total), saleBranch);
  if (await saveData()) {
    document.getElementById('sale-form').reset();
    document.getElementById('sale-branch').value = saleBranch;
    setDefaultSaleDate();
    fillSharedControls();
    fillSaleProducts();
    renderSaleRecords();
    message.textContent = serverMode ? 'Sale saved to the shared inventory.' : 'Sale saved in this browser.';
    message.classList.add('success');
    window.dispatchEvent(new Event('recordschange'));
  }
});

window.addEventListener('branchchange', function () {
  fillSharedControls();
  fillSaleProducts();
  renderSaleRecords();
});
window.addEventListener('recordschange', function () {
  fillSharedControls();
  fillSaleProducts();
  renderSaleRecords();
});

setDefaultSaleDate();
fillSaleProducts();
renderSaleRecords();
