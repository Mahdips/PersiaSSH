(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get('sessionId') || '';
  const initialLang = params.get('lang') === 'en' ? 'en' : 'fa';
  const api = window.persiassh.sftp;
  const { t, applyI18n } = window.PersiaI18n;

  let currentPath = '/';
  const activeEdits = new Map();

  const pathInput = document.getElementById('path-input');
  const tbody = document.getElementById('file-tbody');
  const dropzone = document.getElementById('dropzone');
  const queueList = document.getElementById('queue-list');
  const statusMsg = document.getElementById('status-msg');

  function fmtSize(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = bytes;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function fmtMode(mode) {
    if (!mode) return '---';
    return (mode & 0o777).toString(8);
  }

  function joinRemote(base, name) {
    if (base === '/') return `/${name}`;
    return `${base.replace(/\/+$/, '')}/${name}`;
  }

  function parentRemote(p) {
    const clean = p.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    return idx <= 0 ? '/' : clean.slice(0, idx);
  }

  function setStatus(msg) {
    if (statusMsg) statusMsg.textContent = msg || '';
  }

  async function loadDir(targetPath) {
    try {
      const list = await api.list(sessionId, targetPath);
      currentPath = targetPath || '/';
      pathInput.value = currentPath;
      renderRows(list);
      setStatus(`${list.length} items`);
    } catch (err) {
      setStatus(err.message || String(err));
    }
  }

  function renderRows(items) {
    tbody.textContent = '';
    const sorted = items.slice().sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const item of sorted) {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'link-btn';
      nameBtn.textContent = item.isDir ? `📁 ${item.name}` : item.name;
      nameBtn.addEventListener('click', () => {
        if (item.isDir) loadDir(joinRemote(currentPath, item.name));
      });
      tdName.appendChild(nameBtn);

      const tdSize = document.createElement('td');
      tdSize.className = 'mono';
      tdSize.textContent = item.isDir ? '—' : fmtSize(item.size);

      const tdPerm = document.createElement('td');
      tdPerm.className = 'mono';
      tdPerm.textContent = fmtMode(item.mode);

      const tdAct = document.createElement('td');
      const fullRemote = joinRemote(currentPath, item.name);

      if (!item.isDir) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.textContent = t('sftpDownload');
        dlBtn.addEventListener('click', async () => {
          await api.download(sessionId, fullRemote, undefined, false);
          setStatus(`${t('sftpDownload')}: ${item.name}`);
        });
        tdAct.appendChild(dlBtn);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = t('sftpEdit');
        editBtn.addEventListener('click', async () => {
          try {
            const res = await api.editRemote(sessionId, fullRemote);
            if (res && res.editId) {
              activeEdits.set(res.editId, fullRemote);
              setStatus(`${t('sftpEdit')}: ${item.name}`);
            }
          } catch (err) {
            setStatus(err.message || String(err));
          }
        });
        tdAct.appendChild(editBtn);
      }

      const renBtn = document.createElement('button');
      renBtn.type = 'button';
      renBtn.textContent = t('sftpRename');
      renBtn.addEventListener('click', async () => {
        const next = window.prompt(t('sftpRename'), item.name);
        if (!next || next === item.name) return;
        try {
          await api.rename(sessionId, fullRemote, joinRemote(currentPath, next));
          await loadDir(currentPath);
        } catch (err) {
          setStatus(err.message || String(err));
        }
      });
      tdAct.appendChild(renBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = t('sftpDelete');
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`${t('sftpDelete')}: ${item.name}?`)) return;
        try {
          await api.remove(sessionId, fullRemote, item.isDir);
          await loadDir(currentPath);
        } catch (err) {
          setStatus(err.message || String(err));
        }
      });
      tdAct.appendChild(delBtn);

      tr.append(tdName, tdSize, tdPerm, tdAct);
      tbody.appendChild(tr);
    }
  }

  function renderQueue(items) {
    queueList.textContent = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'queue-row';
      const label = document.createElement('span');
      label.textContent = `${item.type.toUpperCase()} • ${item.label} — ${item.status}${item.error ? ` (${item.error})` : ''}`;
      row.appendChild(label);

      if (item.status === 'running' || item.status === 'queued') {
        const cBtn = document.createElement('button');
        cBtn.type = 'button';
        cBtn.textContent = t('cancel');
        cBtn.addEventListener('click', () => api.cancelTransfer(item.id));
        row.appendChild(cBtn);
      } else if (item.status === 'error' || item.status === 'cancelled') {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.textContent = 'Retry';
        rBtn.addEventListener('click', () => api.retryTransfer(item.id));
        row.appendChild(rBtn);
      }
      queueList.appendChild(row);
    }
  }

  document.getElementById('btn-up').addEventListener('click', () => loadDir(parentRemote(currentPath)));
  document.getElementById('btn-refresh').addEventListener('click', () => loadDir(currentPath));
  document.getElementById('btn-go').addEventListener('click', () => loadDir(pathInput.value.trim() || '/'));
  document.getElementById('btn-upload').addEventListener('click', async () => {
    await api.pickUpload(sessionId, currentPath);
    await loadDir(currentPath);
  });
  document.getElementById('btn-mkdir').addEventListener('click', async () => {
    const name = window.prompt(t('sftpMkdir'));
    if (!name) return;
    try {
      await api.mkdir(sessionId, joinRemote(currentPath, name));
      await loadDir(currentPath);
    } catch (err) {
      setStatus(err.message || String(err));
    }
  });
  document.getElementById('btn-sync-edits').addEventListener('click', async () => {
    for (const [editId, remotePath] of activeEdits.entries()) {
      try {
        const check = await api.checkRemoteEdit(editId);
        if (!check.localChanged) continue;
        let force = false;
        if (check.remoteChanged) {
          force = window.confirm(`Conflict detected on ${remotePath}. Overwrite remote file?`);
          if (!force) continue;
        }
        await api.uploadRemoteEdit(editId, force);
        setStatus(`Saved: ${remotePath}`);
      } catch (err) {
        setStatus(err.message || String(err));
      }
    }
    await loadDir(currentPath);
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await api.uploadFiles(sessionId, currentPath, e.dataTransfer.files);
      await loadDir(currentPath);
    }
  });

  api.onTransfersUpdated(renderQueue);

  applyI18n(initialLang);
  window.PersiaThemes.applyTheme(window.PersiaThemes.getSavedTheme());

  api.home(sessionId).then(loadDir).catch((err) => setStatus(err.message || String(err)));
})();
