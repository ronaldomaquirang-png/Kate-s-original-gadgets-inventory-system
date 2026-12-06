const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let selectedProductGroupKey = null;
let selectedChartCondition = null;

function saleCondition(sale, product) {
  const condition = sale.condition || (product && product.condition) || 'Brand New';
  return condition === 'Secondhand' ? 'Secondhand' : 'Brand New';
}

function productKeyPart(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function productDetailsForSale(sale, productsById) {
  const product = productsById.get(String(sale.productId || ''));
  const snapshot = sale.productSnapshot && typeof sale.productSnapshot === 'object' ?
    sale.productSnapshot : {};
  const liveSpecifications = product && product.specifications ? product.specifications : {};
  const snapshotSpecifications = snapshot.specifications && typeof snapshot.specifications === 'object' ?
    snapshot.specifications : {};
  const specifications = Object.assign({}, liveSpecifications, snapshotSpecifications);
  const model = specifications.model || snapshot.name || sale.productName ||
    (product && product.name) || 'Not recorded';
  const brand = specifications.brand || 'Not recorded';
  const condition = saleCondition(sale, product);
  const specificationParts = [
    specifications.variant && 'Variant: ' + specifications.variant,
    specifications.ram && 'RAM: ' + specifications.ram,
    specifications.color && 'Color: ' + specifications.color,
    specifications.countryOfOrigin && 'Origin: ' + specifications.countryOfOrigin,
    specifications.other && 'Other: ' + specifications.other
  ].filter(Boolean);
  const label = (brand === 'Not recorded' ? '' : brand + ' ') + model +
    (specifications.variant ? ' · ' + specifications.variant : '');
  const key = JSON.stringify([
    brand, model, specifications.variant || '', specifications.ram || '',
    specifications.color || '', specifications.countryOfOrigin || '',
    specifications.other || ''
  ].map(productKeyPart));
  return {
    key: key,
    model: model,
    brand: brand,
    condition: condition,
    specifications: specificationParts.join(' · ') || 'Not recorded',
    label: label,
    productName: snapshot.name || sale.productName || (product && product.name) || model
  };
}

function groupSalesByProduct(sales, productsById) {
  const groups = new Map();
  sales.forEach(function (sale) {
    const details = productDetailsForSale(sale, productsById);
    let group = groups.get(details.key);
    if (!group) {
      group = {
        key: details.key,
        label: details.label,
        details: details,
        quantities: { 'Brand New': 0, Secondhand: 0 },
        sales: { 'Brand New': [], Secondhand: [] }
      };
      groups.set(details.key, group);
    }
    const condition = group.quantities[details.condition] === undefined ? 'Brand New' : details.condition;
    group.quantities[condition] += Number(sale.quantity || 0);
    group.sales[condition].push(sale);
  });
  return groups;
}

function localDateValue(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

function updateDateModeControls() {
  const mode = document.getElementById('analytics-period-mode').value;
  document.getElementById('analytics-day-control').hidden = mode !== 'daily';
  document.getElementById('analytics-range-controls').hidden = mode !== 'custom';
}

function dateModeError() {
  const mode = document.getElementById('analytics-period-mode').value;
  if (mode === 'daily' && !document.getElementById('analytics-selected-day').value) {
    return 'Choose a day to view sales.';
  }
  if (mode !== 'custom') return '';
  const start = document.getElementById('analytics-range-start').value;
  const end = document.getElementById('analytics-range-end').value;
  if (!start || !end) return 'Choose both a start date and an end date.';
  if (start > end) return 'The end date must be on or after the start date.';
  return '';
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
  select.value = oldYear === 'all' || sortedYears.includes(oldYear) ? oldYear : 'all';
}

function getFilteredSales() {
  const selectedBranch = document.getElementById('analytics-branch').value;
  const selectedCategory = document.getElementById('analytics-category').value;
  const selectedYear = document.getElementById('analytics-year').value;
  const selectedMonth = document.getElementById('analytics-month').value;
  const view = document.getElementById('analytics-view').value;
  const periodMode = document.getElementById('analytics-period-mode').value;
  const selectedDay = document.getElementById('analytics-selected-day').value;
  const rangeStart = document.getElementById('analytics-range-start').value;
  const rangeEnd = document.getElementById('analytics-range-end').value;
  const invalidRange = Boolean(dateModeError());
  return data.sales.filter(function (sale) {
    const date = new Date(sale.date);
    if (!Number.isFinite(date.getTime()) || invalidRange) return false;
    const matchesBranch = isBranchScopedRole(currentUser.role) ?
      sale.branch === currentUser.branch :
      (selectedBranch === 'all' || sale.branch === selectedBranch);
    const matchesCategory = selectedCategory === 'all' || sale.category === selectedCategory;
    const matchesYear = selectedYear === 'all' || date.getFullYear() === Number(selectedYear);
    const matchesMonth = view === 'monthly' || selectedMonth === 'all' || date.getMonth() === Number(selectedMonth);
    const saleDate = dateKey(date);
    let matchesPeriod = true;
    if (periodMode === 'daily') matchesPeriod = Boolean(selectedDay) && saleDate === selectedDay;
    if (periodMode === 'monthly') {
      matchesPeriod = (selectedMonth === 'all' || date.getMonth() === Number(selectedMonth)) &&
        (selectedYear === 'all' || date.getFullYear() === Number(selectedYear));
    }
    if (periodMode === 'yearly') {
      matchesPeriod = selectedYear === 'all' || date.getFullYear() === Number(selectedYear);
    }
    if (periodMode === 'custom') {
      matchesPeriod = saleDate >= rangeStart && saleDate <= rangeEnd;
    }
    return matchesBranch && matchesCategory && matchesYear && matchesMonth && matchesPeriod;
  }).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
}

function renderAnalytics() {
  document.getElementById('analytics-chart-tooltip').hidden = true;
  const sales = getFilteredSales();
  const selectedBranch = document.getElementById('analytics-branch').value;
  const selectedYear = document.getElementById('analytics-year').value;
  const selectedMonth = document.getElementById('analytics-month').value;
  const periodMode = document.getElementById('analytics-period-mode').value;
  const periodError = dateModeError();
  const dateError = document.getElementById('analytics-date-error');
  dateError.textContent = periodError;
  dateError.hidden = !periodError;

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

  const productsById = new Map(data.products.map(function (product) {
    return [String(product.id), product];
  }));
  const productGroups = groupSalesByProduct(sales, productsById);
  const scopeName = isBranchScopedRole(currentUser.role) ? currentUser.branch :
    (selectedBranch === 'all' ? 'all branches' : selectedBranch);
  const periodName = selectedYear === 'all' ? 'all years' :
    (selectedMonth === 'all' ? selectedYear : monthNames[Number(selectedMonth)] + ' ' + selectedYear);
  const periodDescription = datePeriodDescription(periodMode, selectedYear, selectedMonth);
  const chartValues = Array.from(productGroups.values()).map(function (group) {
    const newQuantity = group.quantities['Brand New'];
    const secondhandQuantity = group.quantities.Secondhand;
    return {
      label: group.label,
      value: newQuantity + secondhandQuantity,
      count: newQuantity + secondhandQuantity,
      groupKey: group.key,
      group: group,
      series: [
        {
          label: 'Brand New',
          condition: 'Brand New',
          color: '#e94d98',
          value: newQuantity,
          count: newQuantity
        },
        {
          label: 'Secondhand',
          condition: 'Secondhand',
          color: '#8e72d9',
          value: secondhandQuantity,
          count: secondhandQuantity
        }
      ]
    };
  });
  document.getElementById('analytics-chart-title').textContent = 'Products sold by model';
  document.getElementById('analytics-chart-description').textContent =
    periodDescription + ' · ' + scopeName + ' · ' + periodName;
  document.getElementById('analytics-chart').setAttribute('aria-label',
    'Phone models sold during ' + periodDescription +
      ', with Brand New and Secondhand quantities shown separately.');

  const selectedProductGroup = selectedProductGroupKey ?
    productGroups.get(selectedProductGroupKey) : null;
  const chartSales = selectedProductGroup && selectedChartCondition ?
    selectedProductGroup.sales[selectedChartCondition] : sales;
  document.getElementById('analytics-sales-body').innerHTML = chartSales.map(function (sale) {
    const details = productDetailsForSale(sale, productsById);
    const date = new Date(sale.date);
    return '<tr><td>' + escapeHtml(sale.id || '—') +
      '</td><td>' + escapeHtml(details.model) +
      '</td><td>' + escapeHtml(formatImeis(sale) || '—') +
      '</td><td>' + escapeHtml(details.brand) +
      '</td><td class="analytics-specifications">' + escapeHtml(details.specifications) +
      '</td><td>' + escapeHtml(details.condition) +
      '</td><td>' + escapeHtml(sale.quantity == null ? '—' : sale.quantity) +
      '</td><td>' + money(sale.price) +
      '</td><td>' + money(sale.total) +
      '</td><td>' + date.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }) +
      '</td><td>' + escapeHtml(sale.branch || '—') +
      '</td><td>' + escapeHtml(sale.soldBy || '—') + '</td></tr>';
  }).join('');
  document.getElementById('analytics-sales-empty').hidden = chartSales.length > 0;
  document.getElementById('analytics-sales-table').hidden = chartSales.length === 0;
  document.getElementById('analytics-chart-clear').hidden = !selectedProductGroup;
  const selectedTitle = selectedProductGroup ?
    selectedProductGroup.label + ' · ' + selectedChartCondition + ' · ' +
      selectedProductGroup.quantities[selectedChartCondition] + ' units' : '';
  document.getElementById('analytics-sales-table-heading').textContent =
    (selectedTitle ? 'Transactions for ' + selectedTitle : 'All transactions · ' + periodDescription) +
      ' · ' + scopeName + ' · ' + chartSales.length + ' record(s)';
  drawSalesChart('analytics-chart', 'analytics-chart-empty', chartValues, function (item, series) {
    selectedProductGroupKey = item.groupKey;
    selectedChartCondition = series.condition;
    renderAnalytics();
    document.getElementById('analytics-sales-table-heading').scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    });
  }, {
    valueType: 'units',
    minSlotWidth: 64,
    onBarHover: function (item, series) {
      renderProductTooltip(item && item.group, series);
    }
  });
}

function datePeriodDescription(mode, year, month) {
  if (mode === 'all') return 'All dates';
  if (mode === 'daily') {
    const selectedDay = document.getElementById('analytics-selected-day').value;
    return selectedDay ? 'Daily · ' + new Date(selectedDay + 'T00:00:00').toLocaleDateString() : 'Daily';
  }
  if (mode === 'monthly') {
    const monthName = month === 'all' ? 'All months' : monthNames[Number(month)];
    return monthName + ' · ' + (year === 'all' ? 'all years' : year);
  }
  if (mode === 'yearly') return year === 'all' ? 'Yearly · all years' : 'Yearly · ' + year;
  return 'Custom · ' + document.getElementById('analytics-range-start').value +
    ' to ' + document.getElementById('analytics-range-end').value;
}

function renderProductTooltip(group, series) {
  const tooltip = document.getElementById('analytics-chart-tooltip');
  if (!group || !series) {
    tooltip.hidden = true;
    return;
  }
  const conditionSales = group.sales[series.condition];
  const sampleSales = conditionSales.slice(0, 4).map(function (sale) {
    const date = new Date(sale.date);
    return '<div class="chart-tooltip-sale">Selling price: <strong>' + money(sale.price) +
      '</strong> · Sale date: ' + date.toLocaleString() + ' · Branch: ' +
      escapeHtml(sale.branch || '—') + ' · Quantity: ' +
      escapeHtml(sale.quantity == null ? '—' : sale.quantity) + '</div>';
  }).join('');
  const remaining = conditionSales.length - Math.min(conditionSales.length, 4);
  tooltip.innerHTML = '<strong>' + escapeHtml(group.details.model) + '</strong>' +
    '<div>Brand: ' + escapeHtml(group.details.brand) + '</div>' +
    '<div>Specifications: ' + escapeHtml(group.details.specifications) + '</div>' +
    '<div>Condition: ' + escapeHtml(series.condition) + '</div>' +
    '<div>Quantity sold: ' + group.quantities[series.condition] + '</div>' +
    '<div class="chart-tooltip-sales">' + sampleSales +
    (remaining > 0 ? '<div>+' + remaining + ' more sale(s)</div>' : '') + '</div>';
  tooltip.hidden = false;
}

function resetChartSelection() {
  selectedProductGroupKey = null;
  selectedChartCondition = null;
  renderAnalytics();
}

document.getElementById('analytics-branch').addEventListener('change', resetChartSelection);
document.getElementById('analytics-category').addEventListener('change', resetChartSelection);
document.getElementById('analytics-year').addEventListener('change', resetChartSelection);
document.getElementById('analytics-month').addEventListener('change', resetChartSelection);
document.getElementById('analytics-view').addEventListener('change', resetChartSelection);
document.getElementById('analytics-period-mode').addEventListener('change', function () {
  updateDateModeControls();
  resetChartSelection();
});
document.getElementById('analytics-selected-day').addEventListener('change', function () {
  const selectedDay = document.getElementById('analytics-selected-day').value;
  if (selectedDay) {
    const date = new Date(selectedDay + 'T00:00:00');
    const yearSelect = document.getElementById('analytics-year');
    if (yearSelect.value !== 'all') {
      const selectedYear = String(date.getFullYear());
      const availableYears = new Set(data.sales.map(function (sale) {
        return String(new Date(sale.date).getFullYear());
      }));
      yearSelect.value = availableYears.has(selectedYear) || selectedYear === String(new Date().getFullYear()) ?
        selectedYear : 'all';
    }
    const monthSelect = document.getElementById('analytics-month');
    if (monthSelect.value !== 'all') monthSelect.value = String(date.getMonth());
  }
  resetChartSelection();
});
document.getElementById('analytics-range-start').addEventListener('change', resetChartSelection);
document.getElementById('analytics-range-end').addEventListener('change', resetChartSelection);
document.getElementById('analytics-chart-clear').addEventListener('click', resetChartSelection);
window.addEventListener('recordschange', function () {
  selectedProductGroupKey = null;
  selectedChartCondition = null;
  fillAnalyticsYears();
  renderAnalytics();
});
fillAnalyticsYears();
document.getElementById('analytics-selected-day').value = localDateValue(new Date());
updateDateModeControls();
renderAnalytics();
