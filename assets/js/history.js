function renderHistory() {
  const search = document.getElementById('history-search').value.trim().toLowerCase();
  const type = document.getElementById('history-type').value;
  const historyBranch = isBranchScopedRole(currentUser.role) ? currentUser.branch : currentBranch;
  const items = data.events.filter(function (item) {
    const text = (item.title + ' ' + item.detail + ' ' + item.branch).toLowerCase();
    return item.branch === historyBranch && text.includes(search) &&
      (type === 'all' || item.type === type);
  });
  const symbols = { product: '＋', stock: '▤', transfer: '⇄', sale: '₱', delete: '×' };
  document.getElementById('history-list').innerHTML = items.length ? items.map(function (item) {
    const syncStatus = syncStatusFor(item);
    const syncBadge = syncStatus ? '<span class="status-pill ' +
      (syncStatus === 'Pending' ? 'status-low' : 'status-ok') + '">' + syncStatus + '</span>' : '';
    return '<div class="history-item"><span class="history-symbol">' + (symbols[item.type] || '•') +
      '</span><div class="history-detail"><strong>' + escapeHtml(item.title) + '</strong><p>' +
      escapeHtml(item.detail) + '</p></div><div class="history-meta">' + formatDate(item.date) +
      '<span>' + escapeHtml(item.branch) + '</span>' + syncBadge + '</div></div>';
  }).join('') : '<div class="empty-inline">No history matches this filter.</div>';
}

document.getElementById('history-search').addEventListener('input', renderHistory);
document.getElementById('history-type').addEventListener('change', renderHistory);
window.addEventListener('branchchange', renderHistory);
window.addEventListener('recordschange', renderHistory);
renderHistory();
