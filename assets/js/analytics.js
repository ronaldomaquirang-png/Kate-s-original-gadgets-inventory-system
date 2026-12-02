const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function fillAnalyticsYears() {
  const select = document.getElementById('analytics-year');
  const oldYear = select.value;
  const years = new Set(data.sales.map(function (sale) {
    return String(new Date(sale.date).getFullYear());
  }).filter(function (year) { return year !== 'NaN'; }));
  const currentYear = String(new Date().getFullYear());
  years.add(currentYear);
  const sortedYears = Array.from(years).sort().reverse();
  select.innerHTML = '<option value="all">All years</option>' + sortedYears.map(function (year) {
    return '<option value="' + escapeHtml(year) + '">' + escapeHtml(year) + '</option>';
  }).join('');
  select.value = sortedYears.includes(oldYear) ? oldYear : currentYear;
}

function getFilteredSales() {
  const selectedBranch = document.getElementById('analytics-branch').value;
  const selectedCategory = document.getElementById('analytics-category').value;
  const selectedYear = document.getElementById('analytics-year').value;
  const selectedMonth = document.getElementById('analytics-month').value;
  const view = document.getElementById('analytics-view').value;
  return data.sales.filter(function (sale) {
    const date = new Date(sale.date);
    const matchesBranch = isBranchScopedRole(currentUser.role) ?
      sale.branch === currentUser.branch :
      (selectedBranch === 'all' || sale.branch === selectedBranch);
    const matchesCategory = selectedCategory === 'all' || sale.category === selectedCategory;
    const matchesYear = selectedYear === 'all' || date.getFullYear() === Number(selectedYear);
    const matchesMonth = view === 'monthly' || selectedMonth === 'all' || date.getMonth() === Number(selectedMonth);
    return matchesBranch && matchesCategory && matchesYear && matchesMonth;
  }).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
}

function renderAnalytics() {
  const sales = getFilteredSales();
  const selectedBranch = document.getElementById('analytics-branch').value;
  const selectedYear = document.getElementById('analytics-year').value;
  const selectedMonth = document.getElementById('analytics-month').value;
  const view = document.getElementById('analytics-view').value;

  const revenue = sales.reduce(function (sum, sale) { return sum + Number(sale.total || 0); }, 0);
  const units = sales.reduce(function (sum, sale) { return sum + Number(sale.quantity || 0); }, 0);
  document.getElementById('analytics-revenue').textContent = money(revenue);
  document.getElementById('analytics-units').textContent = units;
  document.getElementById('analytics-count').textContent = sales.length;

  const grouped = {};
  sales.forEach(function (sale) {
    if (!grouped[sale.productName]) grouped[sale.productName] = { quantity: 0, revenue: 0 };
    grouped[sale.productName].quantity += Number(sale.quantity || 0);
    grouped[sale.productName].revenue += Number(sale.total || 0);
  });
  const top = Object.keys(grouped).sort(function (a, b) {
    return grouped[b].quantity - grouped[a].quantity;
  }).slice(0, 5);
  document.getElementById('top-products').innerHTML = top.length ? top.map(function (name) {
    return '<div class="top-product-row"><span>' + escapeHtml(name) + '</span><span><strong>' +
      grouped[name].quantity + ' units</strong> · ' + money(grouped[name].revenue) + '</span></div>';
  }).join('') : '<div class="list-empty">No recorded sales for this selection.</div>';

  document.getElementById('analytics-sales-body').innerHTML = sales.map(function (sale) {
    const date = new Date(sale.date);
    return '<tr><td>' + date.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }) +
      '</td><td>' + escapeHtml(sale.branch) + '</td><td>' + escapeHtml(sale.productName) +
      '</td><td>' + escapeHtml(conditionLabel(sale.condition || sale.category)) +
      '</td><td>' + productRegionMarkup(sale.productRegionCode) +
      '</td><td>' + escapeHtml(formatImeis(sale) || '—') + '</td><td>' + money(sale.price) +
      '</td><td>' + money(sale.total) + '</td></tr>';
  }).join('');
  document.getElementById('analytics-sales-empty').hidden = sales.length > 0;
  document.getElementById('analytics-sales-table').hidden = sales.length === 0;

  const scopeName = isBranchScopedRole(currentUser.role) ? currentUser.branch :
    (selectedBranch === 'all' ? 'all branches' : selectedBranch);
  const periodName = selectedYear === 'all' ? 'all years' :
    (selectedMonth === 'all' ? selectedYear : monthNames[Number(selectedMonth)] + ' ' + selectedYear);

  let chartValues = [];
  if (view === 'monthly') {
    const year = selectedYear === 'all' ? new Date().getFullYear() : Number(selectedYear);
    chartValues = monthNames.map(function (name, month) {
      const value = sales.filter(function (sale) {
        const date = new Date(sale.date);
        return date.getMonth() === month && (selectedYear === 'all' || date.getFullYear() === year);
      }).reduce(function (sum, sale) { return sum + Number(sale.total || 0); }, 0);
      return { label: name, value: value };
    });
    document.getElementById('analytics-chart-title').textContent = 'Monthly sales';
    document.getElementById('analytics-chart-description').textContent =
      'Revenue by month · ' + scopeName + ' · ' + periodName;
  } else if (view === 'weekly') {
    const weekTotals = {};
    sales.forEach(function (sale) {
      const date = new Date(sale.date);
      const start = new Date(date);
      start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      const key = dateKey(start);
      const label = monthNames[start.getMonth()] + ' ' + start.getDate() + '–' +
        monthNames[end.getMonth()] + ' ' + end.getDate();
      weekTotals[key] = { label: label, value: (weekTotals[key]?.value || 0) + Number(sale.total || 0) };
    });
    chartValues = Object.keys(weekTotals).sort().map(function (key) {
      return weekTotals[key];
    });
    document.getElementById('analytics-chart-title').textContent = 'Weekly sales';
    document.getElementById('analytics-chart-description').textContent =
      'Revenue by week · ' + scopeName + ' · ' + periodName;
  } else {
    const dayTotals = {};
    sales.forEach(function (sale) {
      const date = new Date(sale.date);
      const key = dateKey(date);
      dayTotals[key] = (dayTotals[key] || 0) + Number(sale.total || 0);
    });
    chartValues = Object.keys(dayTotals).sort().map(function (key) {
      const date = new Date(key + 'T00:00:00');
      return {
        label: weekdayNames[date.getDay()] + ' ' + monthNames[date.getMonth()] + ' ' + date.getDate(),
        value: dayTotals[key]
      };
    });
    document.getElementById('analytics-chart-title').textContent = 'Daily sales';
    document.getElementById('analytics-chart-description').textContent =
      'Revenue by day · ' + scopeName + ' · ' + periodName;
  }

  document.getElementById('analytics-chart').setAttribute('aria-label',
    document.getElementById('analytics-chart-title').textContent);
  document.getElementById('analytics-sales-table-heading').textContent =
    'Sold products for ' + scopeName + ' · ' + periodName;
  drawSalesChart('analytics-chart', 'analytics-chart-empty', chartValues);
}

document.getElementById('analytics-branch').addEventListener('change', renderAnalytics);
document.getElementById('analytics-category').addEventListener('change', renderAnalytics);
document.getElementById('analytics-year').addEventListener('change', renderAnalytics);
document.getElementById('analytics-month').addEventListener('change', renderAnalytics);
document.getElementById('analytics-view').addEventListener('change', renderAnalytics);
window.addEventListener('recordschange', function () {
  fillAnalyticsYears();
  renderAnalytics();
});
fillAnalyticsYears();
renderAnalytics();
