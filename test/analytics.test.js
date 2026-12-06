const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('product analytics chart groups recorded sales by model and condition', function () {
  const elements = {};
  [
    'analytics-year', 'analytics-branch', 'analytics-category', 'analytics-month', 'analytics-view',
    'analytics-period-mode', 'analytics-selected-day', 'analytics-day-control',
    'analytics-range-start', 'analytics-range-end', 'analytics-range-controls', 'analytics-date-error',
    'analytics-revenue', 'analytics-units', 'analytics-count', 'top-products', 'analytics-chart',
    'analytics-chart-title', 'analytics-chart-description', 'analytics-chart-tooltip', 'analytics-sales-body',
    'analytics-sales-empty', 'analytics-sales-table', 'analytics-chart-clear',
    'analytics-sales-table-heading'
  ].forEach(function (id) {
    elements[id] = {
      value: ['analytics-view', 'analytics-period-mode'].includes(id) ? 'daily' :
        (['analytics-year', 'analytics-selected-day', 'analytics-range-start',
          'analytics-range-end'].includes(id) ? '' : 'all'),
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
      price: 50000, total: 50000, quantity: 1,
      productSnapshot: {
        name: 'Repeat model',
        specifications: { brand: 'Apple', model: 'Repeat model', variant: '128GB', ram: '8GB' }
      }
    },
    {
      id: 'sale-used', date: date, branch: 'North', category: 'Phones',
      productName: 'Repeat model', condition: 'Secondhand', imeis: ['222222222222222'],
      price: 1, total: 1, quantity: 1, soldBy: 'Store Admin',
      productSnapshot: {
        name: 'Repeat model',
        specifications: { brand: 'Apple', model: 'Repeat model', variant: '128GB', ram: '8GB' }
      }
    }
  ];
  const previousMonth = new Date();
  previousMonth.setDate(15);
  previousMonth.setMonth(previousMonth.getMonth() - 1);
  previousMonth.setHours(12, 0, 0, 0);
  const previousMonthSale = {
    id: 'sale-prior-month',
    date: previousMonth.toISOString(),
    branch: 'North',
    category: 'Phones',
    productName: 'Repeat model',
    condition: 'Brand New',
    imeis: ['333333333333333'],
    price: 5,
    total: 5,
    quantity: 1,
    productSnapshot: {
      name: 'Repeat model',
      specifications: { brand: 'Apple', model: 'Repeat model', variant: '128GB', ram: '8GB' }
    }
  };
  sales.push(previousMonthSale);
  const chart = {};
  const sandbox = {
    data: { sales: sales, products: [] },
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
    drawSalesChart: function (id, emptyId, values, onBarClick, options) {
      chart.values = values;
      chart.onBarClick = onBarClick;
      chart.options = options;
    }
  };

  const analyticsPath = path.join(__dirname, '..', 'assets', 'js', 'analytics.js');
  vm.runInNewContext(fs.readFileSync(analyticsPath, 'utf8'), sandbox);
  assert.equal(chart.values.length, 1);
  assert.equal(chart.values[0].value, 2);
  assert.equal(chart.values[0].group.details.model, 'Repeat model');
  assert.match(chart.values[0].label, /128GB/);
  assert.deepEqual(Array.from(chart.values[0].series, function (series) {
    return [series.label, series.value];
  }), [['Brand New', 1], ['Secondhand', 1]]);
  chart.options.onBarHover(chart.values[0], chart.values[0].series[0]);
  assert.equal(elements['analytics-chart-tooltip'].hidden, false);
  assert.match(elements['analytics-chart-tooltip'].innerHTML, /Brand: Apple/);
  assert.match(elements['analytics-chart-tooltip'].innerHTML, /128GB/);
  assert.match(elements['analytics-chart-tooltip'].innerHTML, /Selling price: <strong>50000/);
  assert.match(elements['analytics-chart-tooltip'].innerHTML, /Sale date:/);
  assert.match(elements['analytics-chart-tooltip'].innerHTML, /Branch: North/);

  chart.onBarClick(chart.values[0], chart.values[0].series[1]);
  assert.match(elements['analytics-sales-body'].innerHTML, /222222222222222/);
  assert.match(elements['analytics-sales-body'].innerHTML, /Variant: 128GB/);
  assert.match(elements['analytics-sales-body'].innerHTML, /Store Admin/);
  assert.doesNotMatch(elements['analytics-sales-body'].innerHTML, /111111111111111/);
  assert.match(elements['analytics-sales-table-heading'].textContent, /Secondhand/);

  const year = String(new Date().getFullYear());
  elements['analytics-period-mode'].value = 'monthly';
  elements['analytics-year'].value = year;
  elements['analytics-month'].value = String(new Date().getMonth());
  sandbox.renderAnalytics();
  assert.equal(chart.values[0].value, 2);

  elements['analytics-period-mode'].value = 'yearly';
  elements['analytics-month'].value = 'all';
  sandbox.renderAnalytics();
  assert.equal(chart.values[0].value,
    previousMonth.getFullYear() === new Date().getFullYear() ? 3 : 2);

  elements['analytics-period-mode'].value = 'custom';
  elements['analytics-year'].value = 'all';
  elements['analytics-range-start'].value = [
    previousMonth.getFullYear(),
    String(previousMonth.getMonth() + 1).padStart(2, '0'),
    String(previousMonth.getDate()).padStart(2, '0')
  ].join('-');
  sandbox.renderAnalytics();
  assert.equal(chart.values.length, 0);
  assert.equal(elements['analytics-date-error'].hidden, false);
  elements['analytics-range-end'].value = [
    new Date().getFullYear(),
    String(new Date().getMonth() + 1).padStart(2, '0'),
    String(new Date().getDate()).padStart(2, '0')
  ].join('-');
  sandbox.renderAnalytics();
  assert.equal(chart.values[0].value, 3);
});
