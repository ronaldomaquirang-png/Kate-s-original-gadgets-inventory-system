const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('sales chart counts units by condition instead of sale price', function () {
  const elements = {};
  [
    'analytics-year', 'analytics-branch', 'analytics-category', 'analytics-month', 'analytics-view',
    'analytics-revenue', 'analytics-units', 'analytics-count', 'top-products', 'analytics-chart',
    'analytics-chart-title', 'analytics-chart-description', 'analytics-sales-body',
    'analytics-sales-empty', 'analytics-sales-table', 'analytics-chart-clear',
    'analytics-sales-table-heading'
  ].forEach(function (id) {
    elements[id] = {
      value: id === 'analytics-view' ? 'daily' : (id === 'analytics-year' ? '' : 'all'),
      hidden: false,
      addEventListener: function () {},
      setAttribute: function () {},
      scrollIntoView: function () {}
    };
  });

  const date = new Date().toISOString();
  const sales = [
    {
      id: 'sale-new', date: date, branch: 'North', category: 'Phones',
      productName: 'Repeat model', condition: 'Brand New', imeis: ['111111111111111'],
      price: 50000, total: 50000, quantity: 1
    },
    {
      id: 'sale-used', date: date, branch: 'North', category: 'Phones',
      productName: 'Repeat model', condition: 'Secondhand', imeis: ['222222222222222'],
      price: 1, total: 1, quantity: 1
    }
  ];
  const chart = {};
  const sandbox = {
    data: { sales: sales },
    currentUser: { role: 'admin' },
    document: { getElementById: function (id) { return elements[id]; } },
    window: { addEventListener: function () {} },
    isBranchScopedRole: function () { return false; },
    money: function (value) { return String(value); },
    escapeHtml: function (value) { return String(value); },
    conditionLabel: function (value) { return value; },
    productRegionMarkup: function () { return ''; },
    formatImeis: function (sale) { return sale.imeis.join(', '); },
    dateKey: function (value) {
      return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'),
        String(value.getDate()).padStart(2, '0')].join('-');
    },
    drawSalesChart: function (id, emptyId, values, onBarClick) {
      chart.values = values;
      chart.onBarClick = onBarClick;
    }
  };

  const analyticsPath = path.join(__dirname, '..', 'assets', 'js', 'analytics.js');
  vm.runInNewContext(fs.readFileSync(analyticsPath, 'utf8'), sandbox);
  assert.equal(chart.values.length, 1);
  assert.equal(chart.values[0].value, 2);
  assert.deepEqual(Array.from(chart.values[0].series, function (series) {
    return [series.label, series.value];
  }), [['Brand New', 1], ['Secondhand', 1]]);

  chart.onBarClick(chart.values[0], chart.values[0].series[1]);
  assert.match(elements['analytics-sales-body'].innerHTML, /222222222222222/);
  assert.doesNotMatch(elements['analytics-sales-body'].innerHTML, /111111111111111/);
  assert.match(elements['analytics-sales-table-heading'].textContent, /Secondhand/);
});
