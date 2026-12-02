function fillSaleProducts() {
  const productSelect = document.getElementById('sale-product');
  const selectedProduct = productSelect.value;
  const selectedBranch = document.getElementById('sale-branch').value;
  const availableProducts = data.products.filter(function (product) {
    return product.imei && currentQuantity(product, selectedBranch) > 0;
  });
  productSelect.innerHTML = '<option value="">Select an available phone</option>' + availableProducts.map(function (product) {
    const region = productRegionForCode(product.regionCode);
    const regionLabel = region ? ' · ' + region.code : '';
    return '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) +
      regionLabel + ' · IMEI ' + escapeHtml(product.imei) + '</option>';
  }).join('');
  if (availableProducts.some(function (product) { return product.id === selectedProduct; })) {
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
  document.getElementById('sale-imei').value = product ? product.imei : '';
  const region = product ? productRegionForCode(product.regionCode) : null;
  document.getElementById('sale-region').innerHTML = region ? productRegionMarkup(region.code) : '';
  const conditionPrices = product && product.conditionPrices ? product.conditionPrices : null;
  const price = product ? Number(conditionPrices ? conditionPrices[condition] : product.price) : 0;
  document.getElementById('sale-price').value = product ? price.toFixed(2) : '';
  updateSaleTotal();
}

function updateSaleTotal() {
  const price = Number(document.getElementById('sale-price').value || 0);
  document.getElementById('sale-total').textContent = money(price);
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
      '</td><td>' + escapeHtml(sale.imei || '—') + '</td><td>' +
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
document.getElementById('sale-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('sale-product').value;
  });
  const saleBranch = document.getElementById('sale-branch').value;
  const condition = product ? (product.condition || 'Brand New') : 'Brand New';
  const conditionPrices = product && product.conditionPrices ? product.conditionPrices : null;
  const price = product ? Number(conditionPrices ? conditionPrices[condition] : product.price) : 0;
  const date = new Date();
  const soldBy = document.getElementById('sale-sold-by').value.trim();
  const message = document.getElementById('sale-message');
  message.className = 'form-message';
  if (!getAccessibleBranches().includes(saleBranch)) { message.textContent = 'Choose a branch for this sale.'; return; }
  if (!product || !product.imei) { message.textContent = 'Choose an available phone first.'; return; }
  if (!soldBy) { message.textContent = 'Enter who made this sale.'; return; }
  if (currentQuantity(product, saleBranch) !== 1) {
    message.textContent = 'That IMEI is no longer available at this branch. Refresh the phone list.';
    return;
  }
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(date.getTime())) {
    message.textContent = 'Enter a valid price and date.';
    return;
  }
  const total = Number(price.toFixed(2));
  data.sales.unshift({
    id: makeId(),
    productId: product.id,
    productName: product.name,
    category: product.category,
    condition: condition,
    productRegionCode: product.regionCode || '',
    imei: product.imei,
    soldBy: soldBy,
    quantity: 1,
    price: price,
    total: total,
    date: date.toISOString(),
    branch: saleBranch
  });
  product.stock[saleBranch] = 0;
  addEvent('sale', 'Sale recorded: ' + product.name, 'IMEI ' + product.imei + ' · ' + money(total), saleBranch);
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
