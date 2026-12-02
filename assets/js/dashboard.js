function recentSalesByDay() {
  const values = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    const key = dateKey(date);
    const total = data.sales.filter(function (sale) {
      return sale.branch === currentBranch && dateKey(new Date(sale.date)) === key;
    }).reduce(function (sum, sale) { return sum + sale.total; }, 0);
    values.push({ label: date.toLocaleDateString([], { weekday: 'short' }), value: total });
  }
  return values;
}

function renderDashboard() {
  const products = data.products;
  const availableProducts = products.filter(function (product) {
    return (!product.usesImei || recordImeis(product).length > 0) && currentQuantity(product) > 0;
  });
  const units = availableProducts.length;
  const modelKeys = new Set(availableProducts.map(function (product) {
    const specifications = product.specifications || {};
    return [product.name, product.category, specifications.brand, specifications.model,
      specifications.variant, specifications.ram, specifications.color].join('|');
  }));
  const productsNeedingImei = currentUser.role === 'admin' ?
    products.filter(function (product) {
      return recordImeis(product).length === 0 &&
        (product.usesImei || !product.registeredAt);
    }) : [];
  const today = new Date().toDateString();
  const todaySales = data.sales.filter(function (sale) {
    return sale.branch === currentBranch && new Date(sale.date).toDateString() === today;
  });

  document.getElementById('stat-products').textContent = modelKeys.size;
  document.getElementById('stat-units').textContent = units;
  document.getElementById('stat-low').textContent = productsNeedingImei.length;
  document.getElementById('stat-today').textContent = money(todaySales.reduce(function (sum, sale) {
    return sum + sale.total;
  }, 0));

  const lowList = document.getElementById('low-stock-list');
  lowList.innerHTML = productsNeedingImei.length ? productsNeedingImei.slice(0, 5).map(function (product) {
    return '<div class="mini-row"><div class="mini-product"><span class="product-tile">◇</span><span><strong>' +
      escapeHtml(product.name) + '</strong><small>' + escapeHtml(product.category) + '</small></span></div><span class="stock-badge">' +
      'IMEI needed</span></div>';
  }).join('') : '<div class="list-empty">No legacy products need an IMEI.</div>';

  const events = data.events.filter(function (item) {
    return item.branch === currentBranch;
  }).slice(0, 4);
  document.getElementById('recent-activity').innerHTML = events.length ?
    events.map(function (item) {
      const symbols = { product: '＋', stock: '▤', transfer: '⇄', sale: '₱', delete: '×' };
      return '<div class="activity-row"><span class="activity-mark">' + (symbols[item.type] || '•') +
        '</span><div class="activity-copy"><strong>' + escapeHtml(item.title) + '</strong> · ' +
        escapeHtml(item.detail) + '</div><span class="activity-date">' + formatDate(item.date) + '</span></div>';
    }).join('') : '<div class="list-empty">No activity yet. Product and stock changes will appear here.</div>';

  drawSalesChart('dashboard-chart', 'dashboard-chart-empty', recentSalesByDay());
}

window.addEventListener('branchchange', renderDashboard);
window.addEventListener('recordschange', renderDashboard);
document.getElementById('dashboard-add-product').hidden = currentUser.role !== 'admin';
renderDashboard();
