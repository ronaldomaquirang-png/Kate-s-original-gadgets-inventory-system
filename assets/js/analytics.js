function setDefaultAnalyticsDates() {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  document.getElementById('analytics-period').value = 'month';
  document.getElementById('analytics-from').value = dateKey(start);
  document.getElementById('analytics-to').value = dateKey(today);
  document.getElementById('custom-date-fields').hidden = true;
}

function getAnalyticsDates() {
  const period = document.getElementById('analytics-period').value;
  const today = new Date();
  if (period === 'month') {
    return {
      from: dateKey(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: dateKey(today)
    };
  }
  if (period === 'last-month') {
    return {
      from: dateKey(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to: dateKey(new Date(today.getFullYear(), today.getMonth(), 0))
    };
  }
  if (period === 'year') {
    return {
      from: dateKey(new Date(today.getFullYear(), 0, 1)),
      to: dateKey(today)
    };
  }
  return {
    from: document.getElementById('analytics-from').value,
    to: document.getElementById('analytics-to').value
  };
}

function renderAnalytics() {
  const dates = getAnalyticsDates();
  const selectedBranch = document.getElementById('analytics-branch').value;
  const selectedCategory = document.getElementById('analytics-category').value;
  const sales = data.sales.filter(function (sale) {
    const day = dateKey(new Date(sale.date));
    const matchesBranch = selectedBranch === 'all' || sale.branch === selectedBranch;
    const matchesCategory = selectedCategory === 'all' || sale.category === selectedCategory;
    return matchesBranch && matchesCategory &&
      (!dates.from || day >= dates.from) && (!dates.to || day <= dates.to);
  }).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });

  const revenue = sales.reduce(function (sum, sale) { return sum + sale.total; }, 0);
  const units = sales.reduce(function (sum, sale) { return sum + sale.quantity; }, 0);
  document.getElementById('analytics-revenue').textContent = money(revenue);
  document.getElementById('analytics-units').textContent = units;
  document.getElementById('analytics-count').textContent = sales.length;

  const grouped = {};
  sales.forEach(function (sale) {
    if (!grouped[sale.productName]) grouped[sale.productName] = { quantity: 0, revenue: 0 };
    grouped[sale.productName].quantity += sale.quantity;
    grouped[sale.productName].revenue += sale.total;
  });
  const top = Object.keys(grouped).sort(function (a, b) {
    return grouped[b].quantity - grouped[a].quantity;
  }).slice(0, 5);
  document.getElementById('top-products').innerHTML = top.length ? top.map(function (name) {
    return '<div class="top-product-row"><span>' + escapeHtml(name) + '</span><span><strong>' +
      grouped[name].quantity + ' units</strong> · ' + money(grouped[name].revenue) + '</span></div>';
  }).join('') : '<div class="list-empty">No recorded sales in this period.</div>';

  document.getElementById('analytics-sales-body').innerHTML = sales.map(function (sale) {
    return '<tr><td>' + new Date(sale.date).toLocaleDateString() + '</td><td>' + escapeHtml(sale.branch) +
      '</td><td>' + escapeHtml(sale.productName) + '</td><td>' + escapeHtml(sale.category) +
      '</td><td>' + sale.quantity + '</td><td>' + money(sale.price) +
      '</td><td>' + money(sale.total) + '</td></tr>';
  }).join('');
  document.getElementById('analytics-sales-empty').hidden = sales.length > 0;
  document.getElementById('analytics-sales-table').hidden = sales.length === 0;

  const period = document.getElementById('analytics-period').value;
  const labels = {
    month: 'this month',
    'last-month': 'last month',
    year: 'this year',
    custom: 'custom dates'
  };
  document.getElementById('analytics-chart-description').textContent =
    'Revenue by branch · ' + labels[period];

  const chart = document.getElementById('analytics-chart-empty');
  if (period === 'custom' && dates.from && dates.to && dates.from > dates.to) {
    chart.hidden = false;
    chart.textContent = 'The start date must be before the end date.';
    document.getElementById('analytics-chart').hidden = true;
    return;
  }
  chart.innerHTML = 'No sales in this period.<br>Record sales to build your history.';
  const branchTotals = branches.map(function (branch) {
    const branchSales = sales.filter(function (sale) { return sale.branch === branch; });
    return {
      label: branch,
      value: branchSales.reduce(function (sum, sale) { return sum + sale.total; }, 0)
    };
  });
  drawSalesChart('analytics-chart', 'analytics-chart-empty', branchTotals);
}

document.getElementById('apply-analytics').addEventListener('click', renderAnalytics);
document.getElementById('analytics-branch').addEventListener('change', renderAnalytics);
document.getElementById('analytics-category').addEventListener('change', renderAnalytics);
document.getElementById('analytics-period').addEventListener('change', function () {
  const custom = document.getElementById('analytics-period').value === 'custom';
  document.getElementById('custom-date-fields').hidden = !custom;
  renderAnalytics();
});
document.getElementById('analytics-from').addEventListener('change', renderAnalytics);
document.getElementById('analytics-to').addEventListener('change', renderAnalytics);
window.addEventListener('recordschange', renderAnalytics);
setDefaultAnalyticsDates();
renderAnalytics();
