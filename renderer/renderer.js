(() => {
  const state = {
    entries: [],
    filters: {
      target: ['All', 'Files', 'Folders', 'Background', 'Drive'],
      scope: 'Both',
      filter: '',
      includeSystem: false
    },
    selected: new Set(),
    isAdmin: false
  };

  const els = {
    search: document.getElementById('search'),
    targets: document.querySelectorAll('#targets input[type="checkbox"]'),
    scope: document.getElementById('scope'),
    includeSystem: document.getElementById('include-system'),
    refresh: document.getElementById('refresh-btn'),
    enable: document.getElementById('enable-btn'),
    disable: document.getElementById('disable-btn'),
    backup: document.getElementById('backup-btn'),
    restore: document.getElementById('restore-btn'),
    body: document.getElementById('entries-body'),
    selectAll: document.getElementById('select-all'),
    selectionCount: document.getElementById('selection-count'),
    countSummary: document.getElementById('count-summary'),
    tableCaption: document.getElementById('table-caption'),
    adminStatus: document.getElementById('admin-status'),
    lastRefreshed: document.getElementById('last-refreshed'),
    toast: document.getElementById('toast'),
    loading: document.getElementById('loading')
  };

  function debounce(fn, wait = 250) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }

  function setLoading(isLoading) {
    els.loading.classList.toggle('hidden', !isLoading);
  }

  function showToast(message, isError = false) {
    els.toast.textContent = message;
    els.toast.classList.toggle('error', isError);
    els.toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
  }

  function readFiltersFromUi() {
    const selectedTargets = Array.from(els.targets)
      .filter((checkbox) => checkbox.checked)
      .map((checkbox) => checkbox.value);

    state.filters = {
      target: selectedTargets.length ? selectedTargets : ['All'],
      scope: els.scope.value,
      filter: els.search.value.trim(),
      includeSystem: els.includeSystem.checked
    };
  }

  function pruneSelection() {
    const availablePaths = new Set(state.entries.map((e) => e.RegistryPath));
    state.selected.forEach((path) => {
      if (!availablePaths.has(path)) {
        state.selected.delete(path);
      }
    });
  }

  function updateSelectionCount() {
    const count = state.selected.size;
    els.selectionCount.textContent = `${count} selected`;
  }

  function updateSelectAllCheckbox() {
    const total = state.entries.length;
    const selected = state.selected.size;
    els.selectAll.checked = total > 0 && selected === total;
    els.selectAll.indeterminate = selected > 0 && selected < total;
  }

  function statusBadge(entry) {
    const isDisabled = Boolean(entry.Disabled);
    const cls = isDisabled ? 'disabled' : 'enabled';
    const text = isDisabled ? 'Disabled' : 'Enabled';
    return `<span class="badge ${cls}">${text}</span>`;
  }

  function kindBadge(entry) {
    const cls = entry.Kind === 'Verb' ? 'verb' : 'handler';
    return `<span class="badge ${cls}">${entry.Kind}</span>`;
  }

  function scopeBadge(entry) {
    return `<span class="badge scope">${entry.Scope}</span>`;
  }

  function formatPath(path) {
    if (!path) return '';
    const parts = path.split('\\');
    if (parts.length <= 3) return path;
    return `...\\${parts.slice(-3).join('\\')}`;
  }

  function renderTable() {
    if (!state.entries.length) {
      els.body.innerHTML = `<tr><td colspan="7" class="muted">No entries match your filters.</td></tr>`;
      updateSelectionCount();
      updateSelectAllCheckbox();
      return;
    }

    const rows = state.entries.map((entry) => {
      const display = entry.DisplayName || entry.Name || '(no name)';
      const secondary = entry.Name && entry.Name !== display
        ? entry.Name
        : (entry.RegistryDisplay || '');
      const registryLabel = formatPath(entry.RegistryDisplay || entry.RegistryPath || '');
      const isSelected = state.selected.has(entry.RegistryPath);
      return `
        <tr data-path="${entry.RegistryPath}">
          <td><input type="checkbox" class="row-select" data-path="${entry.RegistryPath}" ${isSelected ? 'checked' : ''}></td>
          <td>
            <div class="ellipsis" title="${display}">${display}</div>
            <div class="muted micro" title="${secondary}">${secondary}</div>
          </td>
          <td>${kindBadge(entry)}</td>
          <td>${entry.Target}</td>
          <td>${scopeBadge(entry)}</td>
          <td>${statusBadge(entry)}</td>
          <td class="muted micro ellipsis" title="${entry.RegistryDisplay || entry.RegistryPath}">${registryLabel}</td>
        </tr>
      `;
    });

    els.body.innerHTML = rows.join('');

    // Wire up row selection listeners.
    document.querySelectorAll('.row-select').forEach((checkbox) => {
      checkbox.addEventListener('change', (event) => {
        const path = event.target.getAttribute('data-path');
        if (event.target.checked) {
          state.selected.add(path);
        } else {
          state.selected.delete(path);
        }
        updateSelectionCount();
        updateSelectAllCheckbox();
      });
    });

    updateSelectionCount();
    updateSelectAllCheckbox();
  }

  function updateMeta() {
    const total = state.entries.length;
    const disabled = state.entries.filter((e) => e.Disabled).length;
    els.countSummary.textContent = `${total} entries • ${disabled} disabled`;
    els.tableCaption.textContent = total ? 'Live registry view' : 'No entries loaded';
    els.adminStatus.textContent = state.isAdmin ? 'Running with Administrator rights' : 'Running as standard user';
    els.adminStatus.classList.toggle('muted', !state.isAdmin);
    els.lastRefreshed.textContent = `Last refresh: ${new Date().toLocaleTimeString()}`;
  }

  async function refreshEntries(options = {}) {
    readFiltersFromUi();
    setLoading(true);

    if (!window.ctx || !window.ctx.list) {
      showToast('Bridge not ready. Is preload loaded?', true);
      setLoading(false);
      return;
    }

    try {
      const result = await window.ctx.list(state.filters);
      state.entries = Array.isArray(result.entries) ? result.entries : [];
      state.isAdmin = Boolean(result.isAdmin);
      pruneSelection();
      renderTable();
      updateMeta();
      if (options.userInitiated) {
        showToast('Entries refreshed');
      }
    } catch (err) {
      showToast(`Failed to load entries: ${err.message}`, true);
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function updateSelection(enable) {
    const paths = Array.from(state.selected);
    if (!paths.length) {
      showToast('Select at least one entry first.', true);
      return;
    }

    setLoading(true);
    try {
      const result = await window.ctx.update({ paths, enable });
      const okCount = (result.results || []).filter((r) => r.Status === 'ok').length;
      const errorCount = (result.results || []).filter((r) => r.Status === 'error').length;
      const missing = (result.results || []).filter((r) => r.Status === 'missing').length;

      const verb = enable ? 'enabled' : 'disabled';
      showToast(`${okCount} ${verb}, ${missing} missing, ${errorCount} errors${result.isAdmin ? '' : ' (user mode)'}`);
      await refreshEntries();
    } catch (err) {
      showToast(`Failed to update: ${err.message}`, true);
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleBackup() {
    setLoading(true);
    try {
      readFiltersFromUi();
      const result = await window.ctx.backup(state.filters);
      if (result && result.canceled) {
        setLoading(false);
        return;
      }

      showToast(`Saved ${result.count || 0} entries to ${result.path}`);
    } catch (err) {
      showToast(`Backup failed: ${err.message}`, true);
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleRestore() {
    setLoading(true);
    try {
      const result = await window.ctx.restore();
      if (result && result.canceled) {
        setLoading(false);
        return;
      }

      const okCount = (result.restored || []).filter((r) => r.Status === 'ok').length;
      const errorCount = (result.restored || []).filter((r) => r.Status === 'error').length;
      showToast(`Restored ${okCount} entries${errorCount ? `, ${errorCount} errors` : ''}`);
      await refreshEntries();
    } catch (err) {
      showToast(`Restore failed: ${err.message}`, true);
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  function bindEvents() {
    els.search.addEventListener('input', debounce(() => refreshEntries({ userInitiated: true }), 320));
    els.targets.forEach((checkbox) => {
      checkbox.addEventListener('change', debounce(() => refreshEntries({ userInitiated: true }), 50));
    });
    els.scope.addEventListener('change', () => refreshEntries({ userInitiated: true }));
    els.includeSystem.addEventListener('change', () => refreshEntries({ userInitiated: true }));
    els.refresh.addEventListener('click', () => refreshEntries({ userInitiated: true }));
    els.enable.addEventListener('click', () => updateSelection(true));
    els.disable.addEventListener('click', () => updateSelection(false));
    els.backup.addEventListener('click', handleBackup);
    els.restore.addEventListener('click', handleRestore);

    els.selectAll.addEventListener('change', (event) => {
      if (event.target.checked) {
        state.entries.forEach((entry) => state.selected.add(entry.RegistryPath));
      } else {
        state.selected.clear();
      }
      renderTable();
    });
  }

  function init() {
    bindEvents();
    refreshEntries({ userInitiated: false });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
