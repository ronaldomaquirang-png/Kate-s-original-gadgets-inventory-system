function fillSaleProducts() {
  const productSelect = document.getElementById('sale-product');
  const selectedProduct = productSelect.value;
  const selectedBranch = document.getElementById('sale-branch').value;
  const selectedCategory = document.getElementById('sale-category').value;
  const products = data.products.filter(function (product) {
    return selectedCategory === 'all' || product.category === selectedCategory;
  });
  productSelect.innerHTML = '<option value="">Select a product</option>' + products.map(function (product) {
    return '<option value="' + product.id + '">' + escapeHtml(product.name) +
      ' (' + currentQuantity(product, selectedBranch) + ' on hand)</option>';
  }).join('');
  if (products.some(function (product) { return product.id === selectedProduct; })) {
    productSelect.value = selectedProduct;
  }
  updateSalePrice();
}

function updateSalePrice() {
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('sale-product').value;
  });
  document.getElementById('sale-price').value = product ? Number(product.price).toFixed(2) : '';
  updateSaleTotal();
}

function updateSaleTotal() {
  const quantity = Number(document.getElementById('sale-quantity').value || 0);
  const price = Number(document.getElementById('sale-price').value || 0);
  document.getElementById('sale-total').textContent = money(quantity * price);
}

function renderSaleRecords() {
  const selectedBranch = document.getElementById('sale-branch').value;
  const selectedCategory = document.getElementById('sale-category').value;
  const sales = data.sales.filter(function (sale) {
    return sale.branch === selectedBranch && (selectedCategory === 'all' || sale.category === selectedCategory);
  }).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
  document.getElementById('sale-records-branch').textContent = selectedBranch || 'Choose a branch';
  document.getElementById('sale-records-body').innerHTML = sales.map(function (sale) {
    return '<tr><td>' + new Date(sale.date).toLocaleString() + '</td><td>' + escapeHtml(sale.productName) +
      '</td><td>' + escapeHtml(sale.category) + '</td><td>' + sale.quantity + '</td><td>' +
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

document.getElementById('sale-product').addEventListener('change', updateSalePrice);
document.getElementById('sale-branch').addEventListener('change', function () {
  fillSaleProducts();
  renderSaleRecords();
});
document.getElementById('sale-category').addEventListener('change', function () {
  fillSaleProducts();
  renderSaleRecords();
});
document.getElementById('sale-quantity').addEventListener('input', updateSaleTotal);
document.getElementById('sale-price').addEventListener('input', updateSaleTotal);
document.getElementById('sale-form').addEventListener('submit', function (event) {
  event.preventDefault();
  const product = data.products.find(function (item) {
    return item.id === document.getElementById('sale-product').value;
  });
  const saleBranch = document.getElementById('sale-branch').value;
  const quantity = Number(document.getElementById('sale-quantity').value);
  const price = Number(document.getElementById('sale-price').value);
  const date = new Date(document.getElementById('sale-date').value);
  const message = document.getElementById('sale-message');
  message.className = 'form-message';
  if (!branches.includes(saleBranch)) { message.textContent = 'Choose a branch for this sale.'; return; }
  if (!product) { message.textContent = 'Choose a product first.'; return; }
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
    quantity: quantity,
    price: price,
    total: total,
    date: date.toISOString(),
    branch: saleBranch
  });
  product.stock[saleBranch] -= quantity;
  addEvent('sale', 'Sale recorded: ' + product.name, quantity + ' units · ' + money(total), saleBranch);
  if (saveData()) {
    const category = document.getElementById('sale-category').value;
    document.getElementById('sale-form').reset();
    document.getElementById('sale-branch').value = saleBranch;
    document.getElementById('sale-category').value = category;
    setDefaultSaleDate();
    fillSharedControls();
    fillSaleProducts();
    renderSaleRecords();
    message.textContent = 'Sale saved in this browser.';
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
