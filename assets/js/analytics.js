const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let selectedChartBucket = null;
let selectedChartCondition = null;

function saleCondition(sale) {
  return sale.condition === 'Secondhand' ? 'Secondhand' : 'Brand New';
}

function conditionSeriesFor(sales) {
  const counts = { 'Brand New': 0, Secondhand: 0 };
  sales.forEach(function (sale) {
    counts[saleCondition(sale)] += Number(sale.quantity || 0);
  });
  return [
    {
      label: 'Brand New',
      condition: 'Brand New',
      color: '#e94d98',
      value: counts['Brand New'],
      count: counts['Brand New']
    },
    {
      label: 'Secondhand',
      condition: 'Secondhand',
      color: '#8e72d9',
      value: counts.Secondhand,
      count: counts.Secondhand
    }
  ];
}

function chartBucket(label, sales, properties) {
  const series = conditionSeriesFor(sales);
  const units = series.reduce(function (sum, item) { return sum + item.value; }, 0);
  return Object.assign({
    label: label,
    value: units,
    count: units,
    series: series
  }, properties);
}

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

  const grouped = new Map();
  sales.forEach(function (sale) {
    if (!grouped.has(sale.productName)) {
      grouped.set(sale.productName, { quantity: 0, revenue: 0 });
    }
    const product = grouped.get(sale.productName);
    product.quantity += Number(sale.quantity || 0);
    product.revenue += Number(sale.total || 0);
  });
  const top = Array.from(grouped.keys()).sort(function (a, b) {
    return grouped.get(b).quantity - grouped.get(a).quantity;
  }).slice(0, 5);
  document.getElementById('top-products').innerHTML = top.length ? top.map(function (name) {
    return '<div class="top-product-row"><span>' + escapeHtml(name) + '</span><span><strong>' +
      grouped.get(name).quantity + ' units</strong> · ' + money(grouped.get(name).revenue) + '</span></div>';
  }).join('') : '<div class="list-empty">No recorded sales for this selection.</div>';

  const scopeName = isBranchScopedRole(currentUser.role) ? currentUser.branch :
    (selectedBranch === 'all' ? 'all branches' : selectedBranch);
  const periodName = selectedYear === 'all' ? 'all years' :
    (selectedMonth === 'all' ? selectedYear : monthNames[Number(selectedMonth)] + ' ' + selectedYear);

  let chartValues = [];
  if (view === 'monthly') {
    const year = selectedYear === 'all' ? new Date().getFullYear() : Number(selectedYear);
    chartValues = monthNames.map(function (name, month) {
      const bucketSales = sales.filter(function (sale) {
        const date = new Date(sale.date);
        return date.getMonth() === month && (selectedYear === 'all' || date.getFullYear() === year);
      });
      return chartBucket(name, bucketSales, {
        view: 'monthly',
        month: month,
        year: selectedYear
      });
    });
    document.getElementById('analytics-chart-title').textContent = 'Monthly units sold';
    document.getElementById('analytics-chart-description').textContent =
      'Units sold by condition · ' + scopeName + ' · ' + periodName;
  } else if (view === 'weekly') {
    const weekTotals = new Map();
    sales.forEach(function (sale) {
      const date = new Date(sale.date);
      const start = new Date(date);
      start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      const key = dateKey(start);
      const label = monthNames[start.getMonth()] + ' ' + start.getDate() + '–' +
        monthNames[end.getMonth()] + ' ' + end.getDate();
      let bucket = weekTotals.get(key);
      if (!bucket) {
        bucket = { label: label, key: key, view: 'weekly', sales: [] };
        weekTotals.set(key, bucket);
      }
      bucket.sales.push(sale);
    });
    chartValues = Array.from(weekTotals.values()).sort(function (a, b) {
      return a.key.localeCompare(b.key);
    }).map(function (bucket) {
      return chartBucket(bucket.label, bucket.sales, {
        key: bucket.key,
        view: bucket.view
      });
    });
    document.getElementById('analytics-chart-title').textContent = 'Weekly units sold';
    document.getElementById('analytics-chart-description').textContent =
      'Units sold by condition · ' + scopeName + ' · ' + periodName;
  } else {
    const dayTotals = new Map();
    sales.forEach(function (sale) {
      const date = new Date(sale.date);
      const key = dateKey(date);
      let bucket = dayTotals.get(key);
      if (!bucket) {
        bucket = { key: key, sales: [] };
        dayTotals.set(key, bucket);
      }
      bucket.sales.push(sale);
    });
    chartValues = Array.from(dayTotals.values()).sort(function (a, b) {
      return a.key.localeCompare(b.key);
    }).map(function (bucket) {
      const key = bucket.key;
      const date = new Date(key + 'T00:00:00');
      const label = weekdayNames[date.getDay()] + ' ' + monthNames[date.getMonth()] + ' ' + date.getDate();
      return chartBucket(label, bucket.sales, { key: key, view: 'daily' });
    });
    document.getElementById('analytics-chart-title').textContent = 'Daily units sold';
    document.getElementById('analytics-chart-description').textContent =
      'Units sold by condition · ' + scopeName + ' · ' + periodName;
  }

  document.getElementById('analytics-chart').setAttribute('aria-label',
    document.getElementById('analytics-chart-title').textContent +
      '. Bars separate Brand New and Secondhand units.');

  const chartSales = selectedChartBucket ?
    sales.filter(function (sale) {
      return saleMatchesChartBucket(sale, selectedChartBucket) &&
        saleCondition(sale) === selectedChartCondition;
    }) : sales;
  document.getElementById('analytics-sales-body').innerHTML = chartSales.map(function (sale) {
    const date = new Date(sale.date);
    return '<tr><td>' + date.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }) +
      '</td><td>' + escapeHtml(sale.branch) + '</td><td>' + escapeHtml(sale.productName) +
      '</td><td>' + escapeHtml(conditionLabel(sale.condition || sale.category)) +
      '</td><td>' + productRegionMarkup(sale.productRegionCode) +
      '</td><td>' + escapeHtml(formatImeis(sale) || '—') + '</td><td>' + money(sale.price) +
      '</td><td>' + money(sale.total) + '</td></tr>';
  }).join('');
  document.getElementById('analytics-sales-empty').hidden = chartSales.length > 0;
  document.getElementById('analytics-sales-table').hidden = chartSales.length === 0;
  document.getElementById('analytics-chart-clear').hidden = !selectedChartBucket;
  const selectedPeriod = selectedChartBucket ?
    (selectedChartBucket.view === 'monthly' ?
      monthNames[selectedChartBucket.month] + ' · ' +
        (selectedChartBucket.year === 'all' ? 'all years' : selectedChartBucket.year) :
      selectedChartBucket.label) : periodName;
  document.getElementById('analytics-sales-table-heading').textContent =
    'Sold products for ' + selectedPeriod +
      (selectedChartCondition ? ' · ' + selectedChartCondition : '') + ' · ' + scopeName +
      (selectedChartBucket ? ' · ' + chartSales.length + ' sale(s)' : '');
  drawSalesChart('analytics-chart', 'analytics-chart-empty', chartValues, function (bucket, series) {
    selectedChartBucket = bucket;
    selectedChartCondition = series.condition;
    renderAnalytics();
    document.getElementById('analytics-sales-table-heading').scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    });
  }, { valueType: 'units' });
}

function saleMatchesChartBucket(sale, bucket) {
  const date = new Date(sale.date);
  if (!Number.isFinite(date.getTime())) return false;
  if (bucket.view === 'monthly') {
    return date.getMonth() === bucket.month &&
      (bucket.year === 'all' || date.getFullYear() === Number(bucket.year));
  }
  if (bucket.view === 'weekly') {
    const start = new Date(date);
    start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return dateKey(start) === bucket.key;
  }
  return dateKey(date) === bucket.key;
}

function resetChartSelection() {
  selectedChartBucket = null;
  selectedChartCondition = null;
  renderAnalytics();
}

document.getElementById('analytics-branch').addEventListener('change', resetChartSelection);
document.getElementById('analytics-category').addEventListener('change', resetChartSelection);
document.getElementById('analytics-year').addEventListener('change', resetChartSelection);
document.getElementById('analytics-month').addEventListener('change', resetChartSelection);
document.getElementById('analytics-view').addEventListener('change', resetChartSelection);
document.getElementById('analytics-chart-clear').addEventListener('click', resetChartSelection);
window.addEventListener('recordschange', function () {
  selectedChartBucket = null;
  selectedChartCondition = null;
  fillAnalyticsYears();
  renderAnalytics();
});
fillAnalyticsYears();
renderAnalytics();
