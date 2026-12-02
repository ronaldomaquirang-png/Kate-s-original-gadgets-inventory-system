const { isDeepStrictEqual } = require('node:util');

const COLLECTIONS = ['products', 'events', 'sales', 'transfers', 'receipts'];
const SPECIFICATION_FIELDS = ['brand', 'model', 'variant', 'ram', 'color'];
const PRODUCT_CONDITIONS = ['Brand New', 'Refurbished', 'Secondhand'];
const PRODUCT_REGION_CODES = [
  'LL/A', 'ZP/A', 'CH/A', 'J/A', 'KH/A', 'ZA/A', 'B/A', 'ZD/A', 'X/A', 'C/A',
  'VC/A', 'HN/A', 'AE/A', 'AH/A', 'TA/A', 'TU/A', 'MY/A', 'TH/A', 'VN/A', 'E/A',
  'LZ/A', 'BR/A', 'FN/A', 'FB/A', 'T/A', 'Y/A', 'QL/A', 'DN/A', 'FD/A', 'NF/A',
  'RU/A', 'QN/A'
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeData(input) {
  if (!isRecord(input)) throw new Error('Inventory data must be an object.');
  const rawBranches = Array.isArray(input.branches) ? input.branches : [];
  if (rawBranches.length > 500) throw new Error('Too many branches.');
  const branches = [];
  const names = new Set();
  rawBranches.forEach(function (value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) {
      throw new Error('Branch names must be between 1 and 80 characters.');
    }
    const branch = value.trim();
    const key = branch.toLocaleLowerCase();
    if (names.has(key)) throw new Error('Branch names must be unique.');
    names.add(key);
    branches.push(branch);
  });

  const branchAddresses = {};
  branches.forEach(function (branch) {
    const address = input.branchAddresses && input.branchAddresses[branch];
    branchAddresses[branch] = typeof address === 'string' ? address.slice(0, 250) : '';
  });

  const products = normalizeArray(input.products, 'products').map(function (product, index) {
    if (!isRecord(product)) throw new Error('Invalid product at position ' + index + '.');
    const id = String(product.id || '');
    const name = String(product.name || '').trim();
    if (!id || id.length > 100 || !name || name.length > 120) throw new Error('Each product needs a valid ID and name.');
    const price = Number(product.price);
    const reorder = Number(product.reorder);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(reorder) || reorder < 0) {
      throw new Error('Product price and reorder level must be non-negative numbers.');
    }
    const stock = {};
    branches.forEach(function (branch) {
      const quantity = Number((product.stock || {})[branch] || 0);
      if (!Number.isSafeInteger(quantity) || quantity < 0) {
        throw new Error('Product stock must be a non-negative whole number.');
      }
      stock[branch] = quantity;
    });
    const specifications = {};
    SPECIFICATION_FIELDS.forEach(function (field) {
      const value = product.specifications && product.specifications[field];
      specifications[field] = typeof value === 'string' ? value.slice(0, 120) : '';
    });
    const condition = PRODUCT_CONDITIONS.includes(product.condition) ? product.condition : 'Brand New';
    const regionCode = String(product.regionCode || '');
    if (regionCode && !PRODUCT_REGION_CODES.includes(regionCode)) {
      throw new Error('Product region code is not recognized.');
    }
    const rawConditionPrices = isRecord(product.conditionPrices) ? product.conditionPrices : {};
    const conditionPrices = {};
    PRODUCT_CONDITIONS.forEach(function (conditionName) {
      const value = Number(rawConditionPrices[conditionName] ?? price);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error('Product condition prices must be non-negative numbers.');
      }
      conditionPrices[conditionName] = value;
    });
    return {
      ...clone(product),
      id: id,
      name: name,
      category: String(product.category || 'Uncategorized').slice(0, 80),
      condition: condition,
      regionCode: regionCode,
      conditionPrices: conditionPrices,
      price: conditionPrices[condition],
      reorder: reorder,
      stock: stock,
      specifications: specifications
    };
  });
  assertUniqueIds(products, 'products');

  const result = { branches: branches, branchAddresses: branchAddresses };
  COLLECTIONS.forEach(function (name) {
    result[name] = normalizeArray(input[name], name).map(function (item) {
      if (!isRecord(item)) throw new Error('Invalid record in ' + name + '.');
      return clone(item);
    });
  });
  return result;
}

function normalizeArray(value, name) {
  if (!Array.isArray(value)) throw new Error(name + ' must be a list.');
  if (value.length > 100000) throw new Error(name + ' contains too many records.');
  return value;
}

function assertUniqueIds(records, name) {
  const ids = new Set();
  records.forEach(function (record) {
    if (!record.id || ids.has(String(record.id))) throw new Error(name + ' must have unique IDs.');
    ids.add(String(record.id));
  });
}

function projectDataForUser(data, user) {
  const result = clone(data);
  if (user.role === 'admin') return result;

  const branch = user.branch;
  if (!branch || !data.branches.includes(branch)) throw new Error('This staff account is not assigned to a valid branch.');
  result.branchAddresses = { [branch]: data.branchAddresses[branch] || '' };
  result.products = result.products.map(function (product) {
    product.stock = { [branch]: Number(product.stock[branch] || 0) };
    return product;
  });
  result.sales = result.sales.filter(function (sale) { return sale.branch === branch; });
  result.events = result.events.filter(function (event) { return event.branch === branch; });
  result.transfers = result.transfers.filter(function (transfer) {
    return transfer.fromBranch === branch || transfer.toBranch === branch;
  });
  result.receipts = result.receipts.filter(function (receipt) { return receipt.branch === branch; });
  return result;
}

function appendOnly(previous, next, label, branch) {
  if (next.length < previous.length) throw new Error(label + ' records cannot be deleted by staff.');
  const additions = next.slice(0, next.length - previous.length);
  const retained = next.slice(additions.length);
  if (!isDeepStrictEqual(retained, previous)) throw new Error('Existing ' + label + ' records cannot be changed by staff.');
  if (additions.some(function (item) { return item.branch !== branch; })) {
    throw new Error('Staff can only add ' + label + ' records for their assigned branch.');
  }
  return additions;
}

function addDelta(deltas, productId, amount) {
  const key = String(productId);
  deltas.set(key, (deltas.get(key) || 0) + amount);
}

function validateNewIds(previous, additions, label) {
  const ids = new Set(previous.map(function (item) { return String(item.id); }));
  additions.forEach(function (item) {
    const id = String(item.id || '');
    if (!id || ids.has(id)) throw new Error('New ' + label + ' must have unique IDs.');
    ids.add(id);
  });
}

function validateDate(value, label) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new Error(label + ' must include a valid date.');
  }
}

function validateActor(record, field, user) {
  if (record[field] !== user.displayName) {
    throw new Error('Staff activity must use the signed-in account name.');
  }
}

function mergeStaffData(currentData, submitted, user) {
  const branch = user.branch;
  if (!branch || !currentData.branches.includes(branch)) throw new Error('Your account is not assigned to an active branch.');
  if (!isRecord(submitted) || !isDeepStrictEqual(submitted.branches, currentData.branches)) {
    throw new Error('Staff cannot add, remove, or rename branches.');
  }
  if (!isDeepStrictEqual(submitted.branchAddresses, { [branch]: currentData.branchAddresses[branch] || '' })) {
    throw new Error('Staff cannot edit branch addresses.');
  }
  COLLECTIONS.forEach(function (name) {
    if (!Array.isArray(submitted[name])) throw new Error('Invalid ' + name + ' list.');
  });

  const oldProducts = currentData.products;
  const nextProducts = submitted.products;
  if (!Array.isArray(nextProducts) || nextProducts.length !== oldProducts.length) {
    throw new Error('Staff cannot add or remove products.');
  }
  const oldProductById = new Map(oldProducts.map(function (item) { return [String(item.id), item]; }));
  const nextProductById = new Map(nextProducts.map(function (item) { return [String(item.id), item]; }));
  if (nextProductById.size !== oldProductById.size) throw new Error('Staff cannot add or remove products.');
  oldProducts.forEach(function (oldProduct) {
    const nextProduct = nextProductById.get(String(oldProduct.id));
    if (!nextProduct) throw new Error('Staff cannot add or remove products.');
    const oldWithoutStock = clone(oldProduct);
    const nextWithoutStock = clone(nextProduct);
    delete oldWithoutStock.stock;
    delete nextWithoutStock.stock;
    if (!isDeepStrictEqual(oldWithoutStock, nextWithoutStock)) {
      throw new Error('Staff cannot edit product details.');
    }
    const stockKeys = Object.keys(nextProduct.stock || {});
    if (stockKeys.some(function (key) { return key !== branch; })) {
      throw new Error('Staff can only access stock at their assigned branch.');
    }
    const quantity = Number((nextProduct.stock || {})[branch] || 0);
    if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Stock must be a non-negative whole number.');
  });

  const oldSales = currentData.sales.filter(function (sale) { return sale.branch === branch; });
  const newSales = appendOnly(oldSales, submitted.sales, 'sales', branch);
  const oldEvents = currentData.events.filter(function (item) { return item.branch === branch; });
  const newEvents = appendOnly(oldEvents, submitted.events, 'activity', branch);
  const oldReceipts = currentData.receipts.filter(function (receipt) { return receipt.branch === branch; });
  const newReceipts = appendOnly(oldReceipts, submitted.receipts, 'restock', branch);
  validateNewIds(oldSales, newSales, 'sales');
  validateNewIds(oldEvents, newEvents, 'activity');
  validateNewIds(oldReceipts, newReceipts, 'restock');

  const oldTransfers = currentData.transfers.filter(function (transfer) {
    return transfer.fromBranch === branch || transfer.toBranch === branch;
  });
  const nextTransfers = submitted.transfers;
  const nextTransferById = new Map(nextTransfers.map(function (item) { return [String(item.id), item]; }));
  if (nextTransferById.size !== nextTransfers.length) throw new Error('Transfers must have unique IDs.');
  const oldTransferById = new Map(oldTransfers.map(function (item) { return [String(item.id), item]; }));
  const newTransfers = nextTransfers.filter(function (item) { return !oldTransferById.has(String(item.id)); });
  validateNewIds(oldTransfers, newTransfers, 'transfers');
  const transferUpdates = [];
  oldTransfers.forEach(function (oldTransfer) {
    const nextTransfer = nextTransferById.get(String(oldTransfer.id));
    if (!nextTransfer) throw new Error('Existing transfers cannot be deleted by staff.');
    if (isDeepStrictEqual(oldTransfer, nextTransfer)) return;
    const previous = clone(oldTransfer);
    const next = clone(nextTransfer);
    ['status', 'transferredBy', 'dispatchedAt', 'receivedBy', 'receivedAt'].forEach(function (key) {
      delete previous[key];
      delete next[key];
    });
    if (!isDeepStrictEqual(previous, next)) throw new Error('Staff cannot edit transfer details.');

    if (oldTransfer.status === 'pending' && nextTransfer.status === 'outgoing' &&
        oldTransfer.fromBranch === branch && nextTransfer.transferredBy && nextTransfer.dispatchedAt &&
        nextTransfer.receivedBy === oldTransfer.receivedBy && nextTransfer.receivedAt === oldTransfer.receivedAt) {
      validateActor(nextTransfer, 'transferredBy', user);
      validateDate(nextTransfer.dispatchedAt, 'Transfer dispatch');
      transferUpdates.push({ transfer: nextTransfer, action: 'dispatch' });
    } else if (oldTransfer.status === 'outgoing' && nextTransfer.status === 'received' &&
        oldTransfer.toBranch === branch && nextTransfer.receivedBy && nextTransfer.receivedAt &&
        nextTransfer.transferredBy === oldTransfer.transferredBy &&
        nextTransfer.dispatchedAt === oldTransfer.dispatchedAt) {
      validateActor(nextTransfer, 'receivedBy', user);
      validateDate(nextTransfer.receivedAt, 'Transfer receipt');
      transferUpdates.push({ transfer: nextTransfer, action: 'receive' });
    } else {
      throw new Error('This transfer status cannot be changed by your account.');
    }
  });

  const deltas = new Map();
  newSales.forEach(function (sale) {
    const quantity = Number(sale.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Sale quantity must be a positive whole number.');
    const product = oldProductById.get(String(sale.productId));
    const price = Number(sale.price);
    const total = Number(sale.total);
    const condition = String(sale.condition || 'Brand New');
    if (!PRODUCT_CONDITIONS.includes(condition)) throw new Error('Sale has an invalid product condition.');
    const conditionPrice = Number((product && product.conditionPrices ? product.conditionPrices : {})[condition] ??
      (product ? product.price : 0));
    const submittedRegionCode = String(sale.productRegionCode || '');
    if (!product || sale.productName !== product.name || sale.category !== product.category ||
        condition !== (product.condition || 'Brand New') ||
        (submittedRegionCode && submittedRegionCode !== String(product.regionCode || '')) ||
        !Number.isFinite(price) || price < 0 ||
        price !== conditionPrice ||
        !Number.isFinite(total) || total !== Number((price * quantity).toFixed(2))) {
      throw new Error('Sale details do not match an available product.');
    }
    validateActor(sale, 'soldBy', user);
    validateDate(sale.date, 'Sale');
    addDelta(deltas, sale.productId, -quantity);
  });
  newReceipts.forEach(function (receipt) {
    const quantity = Number(receipt.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Restock quantity must be a positive whole number.');
    const product = oldProductById.get(String(receipt.productId));
    if (!product || receipt.productName !== product.name) throw new Error('Restock details do not match an available product.');
    validateActor(receipt, 'receivedBy', user);
    validateDate(receipt.date, 'Restock');
    addDelta(deltas, receipt.productId, quantity);
  });
  newTransfers.forEach(function (transfer) {
    const quantity = Number(transfer.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Transfer quantity must be a positive whole number.');
    const product = oldProductById.get(String(transfer.productId));
    if (!product || transfer.productName !== product.name ||
        !currentData.branches.includes(transfer.fromBranch) ||
        !currentData.branches.includes(transfer.toBranch) || transfer.fromBranch === transfer.toBranch) {
      throw new Error('Transfer details do not match an available product and branch.');
    }
    if (transfer.kind === 'direct' && transfer.status === 'outgoing' && transfer.fromBranch === branch) {
      if (transfer.requestedBy || transfer.receivedBy || transfer.receivedAt) {
        throw new Error('A new outgoing transfer has an invalid status.');
      }
      validateActor(transfer, 'transferredBy', user);
      validateDate(transfer.requestedAt, 'Transfer');
      validateDate(transfer.dispatchedAt, 'Transfer dispatch');
      addDelta(deltas, transfer.productId, -quantity);
    } else if (transfer.kind === 'request' && transfer.status === 'pending' && transfer.toBranch === branch) {
      const sourceProduct = oldProductById.get(String(transfer.productId));
      if (!currentData.branches.includes(transfer.fromBranch) || transfer.fromBranch === branch ||
          !sourceProduct || Number(sourceProduct.stock[transfer.fromBranch] || 0) < quantity) {
        throw new Error('The selected source branch does not have enough stock for this request.');
      }
      if (transfer.transferredBy || transfer.receivedBy || transfer.dispatchedAt || transfer.receivedAt) {
        throw new Error('A new transfer request has an invalid status.');
      }
      validateActor(transfer, 'requestedBy', user);
      validateDate(transfer.requestedAt, 'Transfer request');
    } else {
      throw new Error('Staff can only create an outgoing transfer from their branch or a request to their branch.');
    }
  });
  transferUpdates.forEach(function (update) {
    const transfer = update.transfer;
    const quantity = Number(transfer.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Transfer quantity must be a positive whole number.');
    if (update.action === 'dispatch') addDelta(deltas, transfer.productId, -quantity);
    else addDelta(deltas, transfer.productId, quantity);
  });

  oldProducts.forEach(function (oldProduct) {
    const submittedProduct = nextProductById.get(String(oldProduct.id));
    const oldQuantity = Number(oldProduct.stock[branch] || 0);
    const expected = oldQuantity + (deltas.get(String(oldProduct.id)) || 0);
    if (expected < 0 || Number(submittedProduct.stock[branch] || 0) !== expected) {
      throw new Error('Stock changes must match a valid sale, transfer, or restock operation.');
    }
  });
  newEvents.forEach(function (record) {
    if (!record.id) throw new Error('New records must include an ID and date.');
    validateDate(record.date, 'Activity');
  });

  const merged = clone(currentData);
  merged.products.forEach(function (product) {
    product.stock[branch] = Number(nextProductById.get(String(product.id)).stock[branch] || 0);
  });
  merged.sales = newSales.concat(merged.sales);
  merged.events = newEvents.concat(merged.events);
  merged.receipts = newReceipts.concat(merged.receipts);
  newTransfers.forEach(function (transfer) { merged.transfers.unshift(clone(transfer)); });
  transferUpdates.forEach(function (update) {
    const index = merged.transfers.findIndex(function (item) {
      return String(item.id) === String(update.transfer.id);
    });
    if (index !== -1) merged.transfers[index] = clone(update.transfer);
  });
  return merged;
}

module.exports = { normalizeData, projectDataForUser, mergeStaffData };
