const { isDeepStrictEqual } = require('node:util');

const COLLECTIONS = ['events', 'sales', 'transfers', 'receipts'];
const SPECIFICATION_FIELDS = ['brand', 'model', 'variant', 'ram', 'color', 'countryOfOrigin', 'other'];
const PRODUCT_CONDITIONS = ['Brand New', 'Secondhand'];
const LEGACY_SUGGESTED_CATEGORIES = ['iPhone', 'Android Phone', 'iPad', 'Android Tablet', 'Other Gadgets'];
const LEGACY_SUGGESTED_BRANDS = [
  'Apple', 'Samsung', 'Xiaomi', 'Oppo', 'Vivo', 'Tecno', 'Infinix', 'Realme', 'Huawei', 'Lenovo'
];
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

function recordImeis(record) {
  if (Array.isArray(record.imeis)) return record.imeis.map(function (imei) { return String(imei || '').trim(); });
  return record.imei ? [String(record.imei).trim()] : [];
}

function sameImeis(left, right) {
  return isDeepStrictEqual(recordImeis(left), recordImeis(right));
}

function usesImei(record) {
  return typeof record.usesImei === 'boolean' ? record.usesImei : recordImeis(record).length > 0;
}

function normalizeCatalog(values, defaults, label) {
  if (values !== undefined && !Array.isArray(values)) throw new Error(label + ' must be a list.');
  const result = [];
  const seen = new Set();
  (defaults.concat(values || [])).forEach(function (value) {
    if (typeof value !== 'string') throw new Error(label + ' entries must be text.');
    const item = value.trim();
    if (!item) return;
    if (item.length > 80) throw new Error(label + ' entries cannot exceed 80 characters.');
    const key = item.toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(item);
  });
  return result;
}

function removeLegacySuggestions(values, suggestions, label) {
  const legacyValues = suggestions.map(function (item) { return item.toLocaleLowerCase(); });
  return normalizeCatalog(values, [], label).filter(function (value) {
    return !legacyValues.includes(value.toLocaleLowerCase());
  });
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
    const reorder = Number(product.reorder || 0);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(reorder) || reorder < 0) {
      throw new Error('Product price and reorder level must be non-negative numbers.');
    }
    const imeis = Array.isArray(product.imeis) ? product.imeis.slice() :
      (product.imei ? [product.imei] : []);
    const normalizedImeis = imeis.map(function (imei) {
      return String(imei || '').trim();
    });
    if (normalizedImeis.length > 2 || normalizedImeis.some(function (imei) { return !/^\d{15}$/.test(imei); })) {
      throw new Error('A phone must have one or two 15-digit IMEIs.');
    }
    if (new Set(normalizedImeis).size !== normalizedImeis.length) {
      throw new Error('The two IMEIs on a phone must be different.');
    }
    const usesImei = typeof product.usesImei === 'boolean' ? product.usesImei : normalizedImeis.length > 0;
    if ((usesImei && !normalizedImeis.length) || (!usesImei && normalizedImeis.length)) {
      throw new Error('IMEI devices need one or two IMEIs, and other devices must not have IMEIs.');
    }
    const stock = {};
    let totalStock = 0;
    branches.forEach(function (branch) {
      const submittedQuantity = Number((product.stock || {})[branch] || 0);
      if (!normalizedImeis.length && typeof product.usesImei !== 'boolean') {
        stock[branch] = 0;
        return;
      }
      if (!Number.isSafeInteger(submittedQuantity) || submittedQuantity < 0 || submittedQuantity > 1) {
        throw new Error('An IMEI can be in stock at only one branch.');
      }
      totalStock += submittedQuantity;
      stock[branch] = submittedQuantity;
    });
    if (totalStock > 1) throw new Error('An IMEI can be in stock at only one branch.');
    const specifications = {};
    SPECIFICATION_FIELDS.forEach(function (field) {
      const value = product.specifications && product.specifications[field];
      const maxLength = field === 'other' ? 500 : 120;
      specifications[field] = typeof value === 'string' ? value.slice(0, maxLength) : '';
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
    const registeredBranch = String(product.registeredBranch || branches.find(function (branch) {
      return stock[branch] === 1;
    }) || '');
    if (registeredBranch && !branches.includes(registeredBranch)) {
      throw new Error('Product registration branch is not recognized.');
    }
    const normalizedProduct = {
      ...clone(product),
      id: id,
      name: name,
      category: String(product.category || 'Uncategorized').slice(0, 80),
      imeis: normalizedImeis,
      usesImei: usesImei,
      registeredBranch: registeredBranch,
      condition: condition,
      regionCode: regionCode,
      conditionPrices: conditionPrices,
      price: conditionPrices[condition],
      reorder: reorder,
      stock: stock,
      specifications: specifications
    };
    delete normalizedProduct.imei;
    return normalizedProduct;
  });
  assertUniqueIds(products, 'products');
  const imeis = new Set();
  products.forEach(function (product) {
    product.imeis.forEach(function (imei) {
      if (imeis.has(imei)) throw new Error('IMEIs must be unique.');
      imeis.add(imei);
    });
  });

  const categories = removeLegacySuggestions(input.categories, LEGACY_SUGGESTED_CATEGORIES, 'Categories');
  const brands = removeLegacySuggestions(input.brands, LEGACY_SUGGESTED_BRANDS, 'Brands');
  products.forEach(function (product) {
    categories.push(product.category);
    brands.push(product.specifications.brand);
  });
  const result = {
    branches: branches,
    branchAddresses: branchAddresses,
    categories: normalizeCatalog(categories, [], 'Categories'),
    brands: normalizeCatalog(brands, [], 'Brands'),
    products: products
  };
  COLLECTIONS.forEach(function (name) {
    result[name] = normalizeArray(input[name], name).map(function (item) {
      if (!isRecord(item)) throw new Error('Invalid record in ' + name + '.');
      const normalizedItem = clone(item);
      if (['sales', 'transfers', 'receipts'].includes(name)) {
        const recordImeis = Array.isArray(item.imeis) ? item.imeis.slice() :
          (item.imei ? [item.imei] : []);
        normalizedItem.imeis = recordImeis.map(function (imei) { return String(imei || '').trim(); });
        if (normalizedItem.imeis.length > 2 ||
            normalizedItem.imeis.some(function (imei) { return !/^\d{15}$/.test(imei); }) ||
            new Set(normalizedItem.imeis).size !== normalizedItem.imeis.length) {
          throw new Error('Sale, transfer, and restock records must have one or two different 15-digit IMEIs.');
        }
        delete normalizedItem.imei;
      }
      return normalizedItem;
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

function removeSyncMetadata(record) {
  ['offlinePending', 'syncStatus', 'syncedAt'].forEach(function (field) {
    delete record[field];
  });
}

function mergeStaffData(currentData, submitted, user) {
  const branch = user.branch;
  if (!branch || !currentData.branches.includes(branch)) throw new Error('Your account is not assigned to an active branch.');
  if (!isRecord(submitted) || !isDeepStrictEqual(submitted.branches, currentData.branches)) {
    throw new Error('Staff cannot add, remove, or rename branches.');
  }
  if (!isDeepStrictEqual(submitted.categories, currentData.categories) ||
      !isDeepStrictEqual(submitted.brands, currentData.brands)) {
    throw new Error('Staff cannot change the shared product categories or brands.');
  }
  if (!isDeepStrictEqual(submitted.branchAddresses, { [branch]: currentData.branchAddresses[branch] || '' })) {
    throw new Error('Staff cannot edit branch addresses.');
  }
  COLLECTIONS.forEach(function (name) {
    if (!Array.isArray(submitted[name])) throw new Error('Invalid ' + name + ' list.');
  });
  if (!Array.isArray(submitted.products)) throw new Error('Invalid products list.');

  const oldProducts = currentData.products;
  const oldProductById = new Map(oldProducts.map(function (item) { return [String(item.id), item]; }));
  const nextProducts = submitted.products;
  const nextProductById = new Map(nextProducts.map(function (item) { return [String(item.id), item]; }));
  if (nextProductById.size !== nextProducts.length) throw new Error('Products must have unique IDs.');
  oldProducts.forEach(function (oldProduct) {
    const nextProduct = nextProductById.get(String(oldProduct.id));
    if (!nextProduct) throw new Error('Staff cannot remove products.');
    const oldWithoutStock = clone(oldProduct);
    const nextWithoutStock = clone(nextProduct);
    delete oldWithoutStock.stock;
    delete nextWithoutStock.stock;
    removeSyncMetadata(oldWithoutStock);
    removeSyncMetadata(nextWithoutStock);
    if (!isDeepStrictEqual(oldWithoutStock, nextWithoutStock)) {
      throw new Error('Staff cannot edit product details.');
    }
    const stockKeys = Object.keys(nextProduct.stock || {});
    if (stockKeys.some(function (key) { return key !== branch; })) {
      throw new Error('Staff can only access stock at their assigned branch.');
    }
    const quantity = Number((nextProduct.stock || {})[branch] || 0);
    if (quantity !== 0 && quantity !== 1) throw new Error('An IMEI can be in stock only once.');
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

  const newProducts = nextProducts.filter(function (product) {
    return !oldProductById.has(String(product.id));
  });
  if (newProducts.length !== newReceipts.length) {
    throw new Error('Each staff-added phone must have one matching supplier restock record.');
  }
  const newProductById = new Map(newProducts.map(function (product) {
    return [String(product.id), product];
  }));
  newReceipts.forEach(function (receipt) {
    const template = oldProductById.get(String(receipt.templateProductId));
    const receivedProduct = newProductById.get(String(receipt.productId));
    const imeis = recordImeis(receipt);
    if (Number(receipt.quantity) !== 1 || !template ||
        (usesImei(template) ? imeis.length < 1 || imeis.length > 2 : imeis.length !== 0) ||
        imeis.some(function (imei) { return !/^\d{15}$/.test(imei); }) ||
        !receivedProduct || receipt.productName !== template.name ||
        !sameImeis(receivedProduct, receipt) || usesImei(receivedProduct) !== usesImei(template)) {
      throw new Error('Restock details do not match a valid product and identifier.');
    }
    validateActor(receipt, 'receivedBy', user);
    validateDate(receipt.date, 'Restock');
    const expectedProduct = clone(template);
    expectedProduct.id = receivedProduct.id;
    expectedProduct.imeis = imeis;
    expectedProduct.registeredBranch = branch;
    delete expectedProduct.imei;
    expectedProduct.stock = { [branch]: 1 };
    const comparableProduct = clone(receivedProduct);
    ['usesImei', 'registeredBy', 'registeredAt', 'modifiedBy', 'modifiedAt'].forEach(function (field) {
      delete expectedProduct[field];
      delete comparableProduct[field];
    });
    removeSyncMetadata(expectedProduct);
    removeSyncMetadata(comparableProduct);
    if (!isDeepStrictEqual(comparableProduct, expectedProduct)) {
      throw new Error('Restocked phone details must match the selected product.');
    }
  });
  newProducts.forEach(function (product) {
    if (!newReceipts.some(function (receipt) { return String(receipt.productId) === String(product.id); })) {
      throw new Error('Staff cannot add products except through a valid IMEI restock.');
    }
  });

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
    const product = oldProductById.get(String(sale.productId));
    const price = Number(sale.price);
    const total = Number(sale.total);
    const condition = String(sale.condition || 'Brand New');
    const imeis = recordImeis(sale);
    if (Number(sale.quantity) !== 1 || !product ||
        (usesImei(product) ? !imeis.length : imeis.length > 0) || !sameImeis(sale, product) ||
        !PRODUCT_CONDITIONS.includes(condition)) {
      throw new Error('Sale must identify one available product.');
    }
    const conditionPrice = Number((product.conditionPrices || {})[condition] ?? product.price);
    const submittedRegionCode = String(sale.productRegionCode || '');
    if (sale.productName !== product.name || sale.category !== product.category ||
        condition !== (product.condition || 'Brand New') ||
        (submittedRegionCode && submittedRegionCode !== String(product.regionCode || '')) ||
        !Number.isFinite(price) || price !== conditionPrice ||
        !Number.isFinite(total) || total !== Number(price.toFixed(2))) {
      throw new Error('Sale details do not match an available product.');
    }
    validateActor(sale, 'soldBy', user);
    validateDate(sale.date, 'Sale');
    addDelta(deltas, sale.productId, -1);
  });

  newTransfers.forEach(function (transfer) {
    const product = oldProductById.get(String(transfer.productId));
    if (Number(transfer.quantity) !== 1 || !product ||
        (usesImei(product) ? !recordImeis(product).length : recordImeis(product).length > 0) ||
        !sameImeis(transfer, product) ||
        !currentData.branches.includes(transfer.fromBranch) ||
        !currentData.branches.includes(transfer.toBranch) || transfer.fromBranch === transfer.toBranch) {
      throw new Error('Transfer must identify one product and use valid branches.');
    }
    if (transfer.kind === 'direct' && transfer.status === 'outgoing' && transfer.fromBranch === branch) {
      if (transfer.requestedBy || transfer.receivedBy || transfer.receivedAt) {
        throw new Error('A new outgoing transfer has an invalid status.');
      }
      validateActor(transfer, 'transferredBy', user);
      validateDate(transfer.requestedAt, 'Transfer');
      validateDate(transfer.dispatchedAt, 'Transfer dispatch');
      addDelta(deltas, transfer.productId, -1);
    } else if (transfer.kind === 'request' && transfer.status === 'pending' && transfer.toBranch === branch) {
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
    if (Number(transfer.quantity) !== 1) throw new Error('A transfer must identify one product.');
    const product = oldProductById.get(String(transfer.productId));
    if (!product || !sameImeis(transfer, product)) throw new Error('Transfer identifier does not match the selected product.');
    addDelta(deltas, transfer.productId, update.action === 'dispatch' ? -1 : 1);
  });

  oldProducts.forEach(function (oldProduct) {
    const submittedProduct = nextProductById.get(String(oldProduct.id));
    const oldQuantity = Number(oldProduct.stock[branch] || 0);
    const expected = oldQuantity + (deltas.get(String(oldProduct.id)) || 0);
    if (expected < 0 || expected > 1 || Number(submittedProduct.stock[branch] || 0) !== expected) {
      throw new Error('IMEI stock changes must match a valid sale or transfer.');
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
  newProducts.forEach(function (product) { merged.products.push(clone(product)); });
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
