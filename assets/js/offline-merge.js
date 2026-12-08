(function (root) {
  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      const result = {};
      Object.keys(value).sort().forEach(function (key) {
        result[key] = canonical(value[key]);
      });
      return result;
    }
    return value;
  }

  function valuesEqual(left, right) {
    return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function mergeValue(base, local, remote, path) {
    if (valuesEqual(local, base)) return clone(remote);
    if (valuesEqual(remote, base) || valuesEqual(local, remote)) return clone(local);
    if (isRecord(base) && isRecord(local) && isRecord(remote)) {
      const merged = {};
      const keys = new Set(Object.keys(base).concat(Object.keys(local), Object.keys(remote)));
      keys.forEach(function (key) {
        const value = mergeValue(base[key], local[key], remote[key], path + '.' + key);
        if (value !== undefined) merged[key] = value;
      });
      return merged;
    }
    throw new Error('Conflicting offline change at ' + path + '.');
  }

  function recordMap(records, label) {
    if (!Array.isArray(records)) throw new Error('Invalid offline ' + label + ' list.');
    const result = new Map();
    records.forEach(function (record) {
      const id = record && String(record.id || '');
      if (!id || result.has(id)) throw new Error('Offline ' + label + ' need unique IDs to sync safely.');
      result.set(id, record);
    });
    return result;
  }

  function withoutServerMetadata(record, label) {
    const result = clone(record);
    ['offlinePending', 'syncStatus', 'syncedAt'].forEach(function (key) { delete result[key]; });
    if (label === 'products') {
      ['registeredBy', 'registeredAt', 'modifiedBy', 'modifiedAt'].forEach(function (key) {
        delete result[key];
      });
    }
    return result;
  }

  function mergeRecordList(baseRecords, localRecords, remoteRecords, label) {
    const base = recordMap(baseRecords, label);
    const local = recordMap(localRecords, label);
    const remote = recordMap(remoteRecords, label);
    const merged = new Map();
    const ids = new Set(Array.from(local.keys()).concat(Array.from(remote.keys())));

    ids.forEach(function (id) {
      const inBase = base.has(id);
      const inLocal = local.has(id);
      const inRemote = remote.has(id);
      if (!inBase) {
        if (inLocal && inRemote) {
          if (!valuesEqual(withoutServerMetadata(local.get(id), label), withoutServerMetadata(remote.get(id), label))) {
            throw new Error('Conflicting offline ' + label + ' ID.');
          }
          merged.set(id, clone(remote.get(id)));
          return;
        }
        merged.set(id, clone(inLocal ? local.get(id) : remote.get(id)));
        return;
      }
      if (!inLocal && !inRemote) return;
      if (!inLocal) {
        if (!valuesEqual(remote.get(id), base.get(id))) {
          throw new Error('Conflicting deletion in offline ' + label + '.');
        }
        return;
      }
      if (!inRemote) {
        if (!valuesEqual(local.get(id), base.get(id))) {
          throw new Error('Conflicting deletion in offline ' + label + '.');
        }
        return;
      }
      const baseRecord = base.get(id);
      const localRecord = local.get(id);
      const remoteRecord = remote.get(id);
      const mergedRecord = mergeValue(baseRecord, localRecord, remoteRecord, label + '.' + id);
      if (remoteRecord.syncStatus === 'successful' &&
          valuesEqual(withoutServerMetadata(localRecord, label), withoutServerMetadata(remoteRecord, label))) {
        merged.set(id, clone(remoteRecord));
      } else {
        if (remoteRecord.syncStatus === 'successful' && localRecord.offlinePending === true) {
          mergedRecord.offlinePending = true;
          delete mergedRecord.syncStatus;
          delete mergedRecord.syncedAt;
        }
        merged.set(id, mergedRecord);
      }
    });

    const additions = [];
    local.forEach(function (record, id) {
      if (!base.has(id) && merged.has(id)) additions.push(merged.get(id));
    });
    remote.forEach(function (record, id) {
      if (!base.has(id) && !local.has(id) && merged.has(id)) additions.push(merged.get(id));
    });
    const retained = [];
    remote.forEach(function (record, id) {
      if (base.has(id) && merged.has(id)) retained.push(merged.get(id));
    });
    local.forEach(function (record, id) {
      if (base.has(id) && merged.has(id) && !remote.has(id)) retained.push(merged.get(id));
    });
    return additions.concat(retained);
  }

  function catalogKey(value) {
    return String(value).toLocaleLowerCase();
  }

  function mergeCatalog(base, local, remote, label) {
    if (valuesEqual(local, base)) return clone(remote);
    if (valuesEqual(remote, base) || valuesEqual(local, remote)) return clone(local);
    const baseKeys = new Set(base.map(catalogKey));
    const localKeys = new Set(local.map(catalogKey));
    const remoteKeys = new Set(remote.map(catalogKey));
    const localRemoved = Array.from(baseKeys).some(function (key) { return !localKeys.has(key); });
    const remoteRemoved = Array.from(baseKeys).some(function (key) { return !remoteKeys.has(key); });
    if (localRemoved || remoteRemoved) {
      throw new Error('Conflicting offline change to ' + label + '.');
    }
    const merged = remote.slice();
    const mergedKeys = new Set(remoteKeys);
    local.forEach(function (value) {
      const key = catalogKey(value);
      if (!mergedKeys.has(key)) {
        merged.push(value);
        mergedKeys.add(key);
      }
    });
    return merged;
  }

  function mergeBranchAddresses(base, local, remote) {
    const merged = {};
    const keys = new Set(Object.keys(base).concat(Object.keys(local), Object.keys(remote)));
    keys.forEach(function (key) {
      const address = mergeValue(base[key], local[key], remote[key], 'branchAddresses.' + key);
      if (address !== undefined) merged[key] = address;
    });
    return merged;
  }

  function mergeOfflineSnapshots(base, local, remote) {
    if (![base, local, remote].every(isRecord)) {
      throw new Error('Offline inventory snapshots are invalid.');
    }
    return {
      branches: mergeCatalog(base.branches || [], local.branches || [], remote.branches || [], 'branches'),
      branchAddresses: mergeBranchAddresses(
        base.branchAddresses || {}, local.branchAddresses || {}, remote.branchAddresses || {}
      ),
      categories: mergeCatalog(base.categories || [], local.categories || [], remote.categories || [], 'categories'),
      brands: mergeCatalog(base.brands || [], local.brands || [], remote.brands || [], 'brands'),
      products: mergeRecordList(base.products, local.products, remote.products, 'products'),
      events: mergeRecordList(base.events, local.events, remote.events, 'events'),
      sales: mergeRecordList(base.sales, local.sales, remote.sales, 'sales'),
      transfers: mergeRecordList(base.transfers, local.transfers, remote.transfers, 'transfers'),
      receipts: mergeRecordList(base.receipts, local.receipts, remote.receipts, 'receipts')
    };
  }

  root.offlineMerge = {
    mergeOfflineSnapshots: mergeOfflineSnapshots,
    valuesEqual: valuesEqual
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.offlineMerge;
})(typeof globalThis === 'undefined' ? this : globalThis);
