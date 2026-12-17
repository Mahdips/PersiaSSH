(function () {
  'use strict';

  const api = window.persiassh;
  const { t, applyI18n } = window.PersiaI18n;
  const { THEMES, applyTheme, getSavedTheme } = window.PersiaThemes;

  const state = {
    servers: [],
    sessions: new Map(), // sessionId -> { serverId, server, tabEl, paneEl, term, fit, search, searchOpen, status }
    activeSessionId: null,
    editingServerId: null,
    stagedKeyToken: null,
    stagedKeyName: null,
    draftTunnels: [],
    fontSize: Number(localStorage.getItem('persiassh-font-size')) || 14,
    themeName: getSavedTheme(),
  };

  const els = {
    serverList: document.getElementById('server-list'),
    searchServers: document.getElementById('search-servers'),
    tabbar: document.getElementById('tabbar'),
    welcomeView: document.getElementById('welcome-view'),
    termStack: document.getElementById('terminal-stack'),
    statusLeft: document.getElementById('status-left'),
    statusRight: document.getElementById('status-right'),
  };

  function setStatus(msg) {
    if (els.statusLeft) els.statusLeft.textContent = msg;
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  document.querySelectorAll('.modal-close').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
  });

  // --- Server List ---
  async function refreshServers() {
    state.servers = await api.servers.list();
    renderServerList();
  }

  function renderServerList() {
    const q = (els.searchServers.value || '').trim().toLowerCase();
    els.serverList.textContent = '';

    const filtered = state.servers.filter((s) => {
      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.host || '').toLowerCase().includes(q) ||
        (s.group || '').toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.style.padding = '12px 6px';
      empty.textContent = t('noServers');
      els.serverList.appendChild(empty);
      return;
    }

    const groups = new Map();
    for (const srv of filtered) {
      const g = srv.group || '';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(srv);
    }

    for (const [groupName, list] of groups.entries()) {
      if (groupName) {
        const gh = document.createElement('div');
        gh.className = 'group-title';
        gh.textContent = groupName;
        els.serverList.appendChild(gh);
      }

      for (const srv of list) {
        const card = document.createElement('div');
        card.className = 'server-card';

        const top = document.createElement('div');
        top.className = 'server-card-top';
        const nameEl = document.createElement('span');
        nameEl.className = 'server-name';
        nameEl.textContent = srv.name;
        const hostEl = document.createElement('span');
        hostEl.className = 'server-host';
        hostEl.textContent = `${srv.username}@${srv.host}:${srv.port}`;
        top.append(nameEl, hostEl);

        const actions = document.createElement('div');
        actions.className = 'server-actions';
        actions.addEventListener('click', (e) => e.stopPropagation());

        const btnConn = document.createElement('button');
        btnConn.type = 'button';
        btnConn.className = 'btn-primary btn-sm';
        btnConn.textContent = t('connect');
        btnConn.addEventListener('click', (e) => {
          e.stopPropagation();
          connectServer(srv);
        });

        const btnEdit = document.createElement('button');
        btnEdit.type = 'button';
        btnEdit.className = 'btn-sm';
        btnEdit.textContent = t('edit');
        btnEdit.addEventListener('click', (e) => {
          e.stopPropagation();
          openServerModal(srv);
        });

        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'btn-danger btn-sm';
        btnDel.textContent = t('del');
        btnDel.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!window.confirm(`${t('del')} ${srv.name}?`)) return;
          await api.servers.delete(srv.id);
          await refreshServers();
        });

        actions.append(btnConn, btnEdit, btnDel);
        card.append(top, actions);
        card.dataset.serverId = srv.id;
        card.addEventListener('click', () => {
          const latest = state.servers.find((x) => x.id === srv.id) || srv;
          connectServer(latest);
        });
        els.serverList.appendChild(card);
      }
    }
  }

  // --- Terminal Sessions ---
  function activateSession(sessionId) {
    state.activeSessionId = sessionId;
    els.welcomeView.style.display = sessionId ? 'none' : 'flex';
    els.termStack.style.display = sessionId ? 'block' : 'none';
    for (const [sid, s] of state.sessions.entries()) {
      const active = sid === sessionId;
      s.tabEl.classList.toggle('active', active);
      s.paneEl.classList.toggle('active', active);
      if (active) {
        setTimeout(() => {
          try {
            s.fit.fit();
            s.term.focus();
          } catch (_) {}
        }, 20);
      }
    }
  }

  function createTerminalPane(sessionId, server) {
    const tabEl = document.createElement('div');
    tabEl.className = 'tab-item';
    const dot = document.createElement('span');
    dot.className = 'status-dot connecting';
    const title = document.createElement('span');
    title.textContent = server.name;
    const sftpBtn = document.createElement('button');
    sftpBtn.type = 'button';
    sftpBtn.className = 'btn-sm';
    sftpBtn.textContent = t('sftp');
    sftpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      api.sftp.openWindow(sessionId, server.name);
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-sm';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeSessionTab(sessionId);
    });
    tabEl.append(dot, title, sftpBtn, closeBtn);
    tabEl.addEventListener('click', () => activateSession(sessionId));
    els.tabbar.appendChild(tabEl);

    const paneEl = document.createElement('div');
    paneEl.className = 'term-pane';

    const searchBar = document.createElement('div');
    searchBar.className = 'term-search-bar';
    const searchInput = document.createElement('input');
    searchInput.className = 'search-input';
    searchInput.setAttribute('data-i18n-placeholder', 'searchTerminalPlaceholder');
    searchInput.placeholder = t('searchTerminalPlaceholder');
    const btnNext = document.createElement('button');
    btnNext.type = 'button';
    btnNext.className = 'btn-sm';
    btnNext.textContent = '▼';
    const btnPrev = document.createElement('button');
    btnPrev.type = 'button';
    btnPrev.className = 'btn-sm';
    btnPrev.textContent = '▲';
    const btnCloseSearch = document.createElement('button');
    btnCloseSearch.type = 'button';
    btnCloseSearch.className = 'btn-sm';
    btnCloseSearch.textContent = '×';
    searchBar.append(searchInput, btnPrev, btnNext, btnCloseSearch);

    const termContainer = document.createElement('div');
    termContainer.className = 'term-container';
    paneEl.append(searchBar, termContainer);
    els.termStack.appendChild(paneEl);

    const theme = applyTheme(state.themeName);
    const term = new window.Terminal({
      cursorBlink: true,
      fontSize: state.fontSize,
      fontFamily: "'DejaVu Sans Mono', 'Liberation Mono', Consolas, 'Courier New', monospace",
      scrollback: 5000,
      theme: theme.term,
    });
    const fit = new window.FitAddon.FitAddon();
    const search = new window.SearchAddon.SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    term.open(termContainer);

    term.onData((data) => {
      api.ssh.write(sessionId, data).catch(() => {});
    });

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      // Inside terminal, Ctrl+Shift+C/V/W/T/N/F/I/P belong to app shortcuts; plain Ctrl+W/T/N go to remote shell
      if (ev.ctrlKey && ev.shiftKey) {
        const k = ev.key.toUpperCase();
        if (k === 'C') {
          const sel = term.getSelection();
          if (sel) navigator.clipboard.writeText(sel).catch(() => {});
          return false;
        }
        if (k === 'V') {
          navigator.clipboard.readText().then((txt) => {
            if (txt) api.ssh.write(sessionId, txt).catch(() => {});
          }).catch(() => {});
          return false;
        }
        if (k === 'F') {
          searchBar.classList.toggle('open');
          if (searchBar.classList.contains('open')) searchInput.focus();
          return false;
        }
        if (k === 'W') { closeSessionTab(sessionId); return false; }
        if (k === 'T') { connectServer(server); return false; }
        if (k === 'N') { openServerModal(null); return false; }
        if (k === 'I') { openSnippetsModal(); return false; }
        if (k === 'P') { openPaletteModal(); return false; }
      }
      return true;
    });

    const doSearch = (dir) => {
      const val = searchInput.value;
      if (!val) return;
      if (dir === 'next') search.findNext(val);
      else search.findPrevious(val);
    };
    searchInput.addEventListener('input', () => doSearch('next'));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch(e.shiftKey ? 'prev' : 'next');
      if (e.key === 'Escape') searchBar.classList.remove('open');
    });
    btnNext.addEventListener('click', () => doSearch('next'));
    btnPrev.addEventListener('click', () => doSearch('prev'));
    btnCloseSearch.addEventListener('click', () => searchBar.classList.remove('open'));

    const entry = {
      sessionId,
      server,
      tabEl,
      dotEl: dot,
      paneEl,
      searchBar,
      term,
      fit,
      search,
      status: 'connecting',
    };
    state.sessions.set(sessionId, entry);
    activateSession(sessionId);
    return entry;
  }

  async function connectServer(server) {
    const sessionId = `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = createTerminalPane(sessionId, server);
    setStatus(`${t('connecting')} ${server.name}`);
    try {
      fitAndResize(entry);
      const res = await api.ssh.connect({
        sessionId,
        serverId: server.id,
        cols: entry.term.cols || 80,
        rows: entry.term.rows || 24,
      });
      entry.status = 'connected';
      entry.dotEl.className = 'status-dot connected';
      const tunCount = (res.tunnels || []).filter((x) => x.ok).length;
      setStatus(`${t('connected')}: ${server.name}${tunCount ? ` • ${t('statusTunnels')}: ${tunCount}` : ''}`);
      setTimeout(() => fitAndResize(entry), 50);
    } catch (err) {
      entry.status = 'disconnected';
      entry.dotEl.className = 'status-dot disconnected';
      entry.term.writeln(`\r\n\x1b[31m[Error] ${err.message || err}\x1b[0m`);
      setStatus(err.message || String(err));
    }
  }

  function fitAndResize(entry) {
    try {
      entry.fit.fit();
      if (entry.status === 'connected') {
        api.ssh.resize(entry.sessionId, entry.term.cols, entry.term.rows).catch(() => {});
      }
    } catch (_) {}
  }

  async function closeSessionTab(sessionId) {
    const entry = state.sessions.get(sessionId);
    if (!entry) return;
    if (entry.status === 'connected' && !window.confirm(t('closeTabConfirm'))) return;
    await api.ssh.disconnect(sessionId).catch(() => {});
    entry.term.dispose();
    entry.tabEl.remove();
    entry.paneEl.remove();
    state.sessions.delete(sessionId);
    const remaining = Array.from(state.sessions.keys());
    activateSession(remaining.length ? remaining[remaining.length - 1] : null);
  }

  api.ssh.onData(({ sessionId, data }) => {
    const entry = state.sessions.get(sessionId);
    if (entry) entry.term.write(data);
  });

  api.ssh.onClosed(({ sessionId }) => {
    const entry = state.sessions.get(sessionId);
    if (entry) {
      entry.status = 'disconnected';
      entry.dotEl.className = 'status-dot disconnected';
      entry.term.writeln(`\r\n\x1b[33m[${t('disconnected')}]\x1b[0m`);
    }
  });

  api.ssh.onError(({ sessionId, error }) => {
    const entry = state.sessions.get(sessionId);
    if (entry) entry.term.writeln(`\r\n\x1b[31m[${error}]\x1b[0m`);
  });

  // --- TOFU Host Key Prompt ---
  let pendingHostKeyReqId = null;
  api.ssh.onHostKeyPrompt((req) => {
    pendingHostKeyReqId = req.requestId;
    const isChanged = req.status === 'changed';
    document.getElementById('hk-title').textContent = t(isChanged ? 'hostKeyChangedTitle' : 'hostKeyPromptTitle');
    document.getElementById('hk-desc').textContent = t(isChanged ? 'hostKeyChangedDesc' : 'hostKeyNewDesc');
    document.getElementById('hk-fp').textContent = `${req.host}:${req.port} (${req.keyType})\n${req.fingerprint}`;
    openModal('modal-hostkey');
  });

  function respondHostKey(decision) {
    if (!pendingHostKeyReqId) return;
    const id = pendingHostKeyReqId;
    pendingHostKeyReqId = null;
    closeModal('modal-hostkey');
    api.ssh.respondHostKey(id, decision).catch(() => {});
  }
  document.getElementById('hk-trust').addEventListener('click', () => respondHostKey('trust-save'));
  document.getElementById('hk-once').addEventListener('click', () => respondHostKey('allow-once'));
  document.getElementById('hk-reject').addEventListener('click', () => respondHostKey('reject'));

  // --- Server Modal ---
  function switchModalTab(tabName) {
    document.querySelectorAll('.modal-tab').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.style.display = p.getAttribute('data-panel') === tabName ? 'block' : 'none';
    });
  }
  document.querySelectorAll('.modal-tab').forEach((b) => {
    b.addEventListener('click', () => switchModalTab(b.getAttribute('data-tab')));
  });

  function renderDraftTunnels() {
    const box = document.getElementById('tunnels-list');
    box.textContent = '';
    state.draftTunnels.forEach((rule, idx) => {
      const row = document.createElement('div');
      row.className = 'form-grid';
      row.style.marginBottom = '8px';

      const typeSel = document.createElement('select');
      [['L', 'Local (-L)'], ['R', 'Remote (-R)'], ['D', 'Dynamic SOCKS5 (-D)']].forEach(([v, lbl]) => {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = lbl;
        typeSel.appendChild(opt);
      });
      typeSel.value = rule.type || 'L';
      typeSel.addEventListener('change', (e) => { rule.type = e.target.value; });

      const bindHostIn = document.createElement('input');
      bindHostIn.value = rule.bindHost || '127.0.0.1';
      bindHostIn.placeholder = '127.0.0.1';
      bindHostIn.addEventListener('input', (e) => { rule.bindHost = e.target.value; });

      const bindPortIn = document.createElement('input');
      bindPortIn.type = 'number';
      bindPortIn.value = String(rule.bindPort || 8080);
      bindPortIn.placeholder = 'Bind Port';
      bindPortIn.addEventListener('input', (e) => { rule.bindPort = Number(e.target.value); });

      const destWrap = document.createElement('div');
      destWrap.style.display = 'flex';
      destWrap.style.gap = '4px';

      const destHostIn = document.createElement('input');
      destHostIn.value = rule.destHost || '127.0.0.1';
      destHostIn.placeholder = 'Dest Host';
      destHostIn.addEventListener('input', (e) => { rule.destHost = e.target.value; });

      const destPortIn = document.createElement('input');
      destPortIn.type = 'number';
      destPortIn.value = String(rule.destPort || 80);
      destPortIn.placeholder = 'Port';
      destPortIn.style.width = '76px';
      destPortIn.addEventListener('input', (e) => { rule.destPort = Number(e.target.value); });

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn-danger btn-sm';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        state.draftTunnels.splice(idx, 1);
        renderDraftTunnels();
      });

      destWrap.append(destHostIn, destPortIn, rmBtn);
      row.append(typeSel, bindHostIn, bindPortIn, destWrap);
      box.appendChild(row);
    });
  }

  document.getElementById('btn-add-tunnel').addEventListener('click', () => {
    state.draftTunnels.push({ type: 'L', bindHost: '127.0.0.1', bindPort: 8080, destHost: '127.0.0.1', destPort: 80, enabled: true });
    renderDraftTunnels();
  });

  function updateAuthRows() {
    const mode = document.getElementById('f-auth-type').value;
    document.getElementById('row-password').style.display = mode === 'password' ? 'flex' : 'none';
    document.getElementById('row-key').style.display = mode === 'key' ? 'flex' : 'none';
    document.getElementById('row-passphrase').style.display = mode === 'key' ? 'flex' : 'none';
  }
  document.getElementById('f-auth-type').addEventListener('change', updateAuthRows);

  document.getElementById('btn-pick-key').addEventListener('click', async () => {
    const res = await api.keys.pickFile();
    if (!res.cancelled && res.token) {
      state.stagedKeyToken = res.token;
      state.stagedKeyName = res.name;
      document.getElementById('f-key-status').textContent = res.name;
    }
  });

  document.getElementById('btn-discover-key').addEventListener('click', async () => {
    const keys = await api.keys.discover();
    if (!keys.length) {
      document.getElementById('f-key-status').textContent = 'No keys found in ~/.ssh';
      return;
    }
    const staged = await api.keys.stageLocal(keys[0].path);
    state.stagedKeyToken = staged.token;
    state.stagedKeyName = staged.name;
    document.getElementById('f-key-status').textContent = `${staged.name} (${keys.length} found)`;
  });

  function openServerModal(server) {
    state.editingServerId = server ? server.id : null;
    state.stagedKeyToken = server ? server.keyToken || null : null;
    state.stagedKeyName = server ? server.keyName || null : null;
    state.draftTunnels = server && Array.isArray(server.tunnels) ? server.tunnels.map((x) => ({ ...x })) : [];

    document.getElementById('f-name').value = server ? server.name || '' : '';
    document.getElementById('f-group').value = server ? server.group || '' : '';
    document.getElementById('f-host').value = server ? server.host || '' : '';
    document.getElementById('f-port').value = server ? server.port || 22 : 22;
    document.getElementById('f-username').value = server ? server.username || 'root' : 'root';
    document.getElementById('f-auth-type').value = server ? server.authType || 'password' : 'password';
    document.getElementById('f-password').value = '';
    document.getElementById('f-passphrase').value = '';
    document.getElementById('f-key-status').textContent = state.stagedKeyName || '';

    document.getElementById('f-proxy-type').value = (server && server.proxy && server.proxy.type) || 'none';
    document.getElementById('f-proxy-host').value = (server && server.proxy && server.proxy.host) || '127.0.0.1';
    document.getElementById('f-proxy-port').value = (server && server.proxy && server.proxy.port) || 10808;
    document.getElementById('f-proxy-user').value = (server && server.proxy && server.proxy.username) || '';
    document.getElementById('f-proxy-pass').value = '';

    updateAuthRows();
    renderDraftTunnels();
    switchModalTab('general');
    openModal('modal-server');
  }

  document.getElementById('server-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const proxyType = document.getElementById('f-proxy-type').value;
    const payload = {
      id: state.editingServerId || undefined,
      name: document.getElementById('f-name').value.trim(),
      group: document.getElementById('f-group').value.trim(),
      host: document.getElementById('f-host').value.trim(),
      port: Number(document.getElementById('f-port').value) || 22,
      username: document.getElementById('f-username').value.trim(),
      authType: document.getElementById('f-auth-type').value,
      password: document.getElementById('f-password').value || undefined,
      passphrase: document.getElementById('f-passphrase').value || undefined,
      keyToken: state.stagedKeyToken,
      keyName: state.stagedKeyName,
      proxy:
        proxyType !== 'none'
          ? {
              type: proxyType,
              host: document.getElementById('f-proxy-host').value.trim() || '127.0.0.1',
              port: Number(document.getElementById('f-proxy-port').value) || 1080,
              username: document.getElementById('f-proxy-user').value.trim(),
              password: document.getElementById('f-proxy-pass').value || undefined,
            }
          : { type: 'none' },
      tunnels: state.draftTunnels,
    };
    try {
      await api.servers.save(payload);
      closeModal('modal-server');
      await refreshServers();
    } catch (err) {
      window.alert(err.message || String(err));
    }
  });

  // --- Settings & Themes & Host Keys ---
  function populateThemeSelect() {
    const sel = document.getElementById('s-theme');
    sel.textContent = '';
    for (const [key, def] of Object.entries(THEMES)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = def.label;
      sel.appendChild(opt);
    }
    sel.value = state.themeName;
  }

  async function refreshHostKeysList() {
    const list = await api.hostKeys.list();
    const box = document.getElementById('hostkeys-list');
    box.textContent = '';
    if (!list.length) {
      const m = document.createElement('div');
      m.className = 'muted';
      m.textContent = t('noHostKeys');
      box.appendChild(m);
      return;
    }
    for (const item of list) {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      const txt = document.createElement('span');
      txt.className = 'mono';
      txt.style.fontSize = '11px';
      txt.textContent = `${item.id} • ${item.fingerprint}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-danger btn-sm';
      btn.textContent = t('revoke');
      btn.addEventListener('click', async () => {
        await api.hostKeys.remove({ host: item.host, port: item.port });
        await refreshHostKeysList();
      });
      row.append(txt, btn);
      box.appendChild(row);
    }
  }

  document.getElementById('s-lang').addEventListener('change', async (e) => {
    const lang = e.target.value === 'en' ? 'en' : 'fa';
    applyI18n(lang);
    await api.app.setUiPrefs({ lang });
    renderServerList();
  });

  document.getElementById('s-theme').addEventListener('change', (e) => {
    state.themeName = e.target.value;
    const theme = applyTheme(state.themeName);
    for (const s of state.sessions.values()) {
      try {
        s.term.options.theme = theme.term;
      } catch (_) {}
    }
  });

  document.getElementById('s-fontsize').addEventListener('change', (e) => {
    const size = Math.min(24, Math.max(11, Number(e.target.value) || 14));
    state.fontSize = size;
    localStorage.setItem('persiassh-font-size', String(size));
    for (const s of state.sessions.values()) {
      s.term.options.fontSize = size;
      fitAndResize(s);
    }
  });

  // --- Snippets ---
  async function refreshSnippets() {
    const list = await api.snippets.list();
    const box = document.getElementById('snippets-list');
    box.textContent = '';
    for (const sn of list) {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = sn.title;
      const cmd = document.createElement('div');
      cmd.className = 'mono muted';
      cmd.style.fontSize = '11px';
      cmd.textContent = sn.command;
      info.append(title, cmd);

      const btns = document.createElement('div');
      btns.style.display = 'flex';
      btns.style.gap = '5px';
      const ins = document.createElement('button');
      ins.type = 'button';
      ins.className = 'btn-primary btn-sm';
      ins.textContent = t('insertSnippet');
      ins.addEventListener('click', () => {
        if (state.activeSessionId) {
          api.ssh.write(state.activeSessionId, sn.command).catch(() => {});
          closeModal('modal-snippets');
        }
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-danger btn-sm';
      del.textContent = t('del');
      del.addEventListener('click', async () => {
        await api.snippets.delete(sn.id);
        await refreshSnippets();
      });
      btns.append(ins, del);
      row.append(info, btns);
      box.appendChild(row);
    }
  }

  function openSnippetsModal() {
    refreshSnippets();
    openModal('modal-snippets');
  }

  document.getElementById('btn-add-snippet').addEventListener('click', async () => {
    const title = document.getElementById('sn-title').value.trim();
    const command = document.getElementById('sn-cmd').value;
    if (!title || !command) return;
    await api.snippets.save({ title, command });
    document.getElementById('sn-title').value = '';
    document.getElementById('sn-cmd').value = '';
    await refreshSnippets();
  });

  // --- Command Palette ---
  function openPaletteModal() {
    const input = document.getElementById('palette-input');
    const listEl = document.getElementById('palette-list');
    input.value = '';
    const commands = [
      { label: t('newServer'), run: () => openServerModal(null) },
      { label: t('settings'), run: () => { populateThemeSelect(); refreshHostKeysList(); openModal('modal-settings'); } },
      { label: t('backup'), run: () => openModal('modal-backup') },
      { label: t('snippets'), run: () => openSnippetsModal() },
    ];
    const render = () => {
      const q = input.value.trim().toLowerCase();
      listEl.textContent = '';
      for (const cmd of commands.filter((c) => !q || c.label.toLowerCase().includes(q))) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'palette-item';
        b.textContent = cmd.label;
        b.addEventListener('click', () => {
          closeModal('modal-palette');
          cmd.run();
        });
        listEl.appendChild(b);
      }
    };
    input.oninput = render;
    render();
    openModal('modal-palette');
    setTimeout(() => input.focus(), 20);
  }

  // --- Backup ---
  document.getElementById('btn-export-backup').addEventListener('click', async () => {
    const password = document.getElementById('b-password').value;
    if (!password || password.length < 4) return;
    const picked = await api.backup.pickExportPath();
    if (picked.cancelled) return;
    await api.backup.writeBackup({ filePath: picked.filePath, password });
    closeModal('modal-backup');
    setStatus(`Exported: ${picked.filePath}`);
  });

  document.getElementById('btn-import-backup').addEventListener('click', async () => {
    const password = document.getElementById('b-password').value;
    if (!password) return;
    const picked = await api.backup.pickImportFile();
    if (picked.cancelled) return;
    try {
      const res = await api.backup.importBackup({ envelope: picked.envelope, password });
      await refreshServers();
      closeModal('modal-backup');
      setStatus(`Imported ${res.imported} servers`);
    } catch (err) {
      window.alert(err.message || String(err));
    }
  });

  // --- Master Password Setup / Unlock ---
  async function checkStorageLock() {
    const st = await api.app.getStorageStatus();
    if (!st.needsMasterPasswordSetup && !st.needsUnlock) return;
    const isSetup = Boolean(st.needsMasterPasswordSetup);
    const titleEl = document.getElementById('mp-title');
    const descEl = document.getElementById('mp-desc');
    const btnEl = document.getElementById('mp-submit');
    const inputEl = document.getElementById('mp-input');
    inputEl.value = '';
    titleEl.textContent = t(isSetup ? 'masterPassSetupTitle' : 'masterPassUnlockTitle');
    descEl.textContent = t(isSetup ? 'masterPassSetupDesc' : 'masterPassUnlockDesc');
    btnEl.textContent = t(isSetup ? 'save' : 'unlock');
    btnEl.onclick = async () => {
      const pw = inputEl.value;
      try {
        if (isSetup) await api.app.setupMasterPassword(pw);
        else await api.app.unlockWithMasterPassword(pw);
        closeModal('modal-master');
        await refreshServers();
      } catch (err) {
        window.alert(err.message || String(err));
      }
    };
    openModal('modal-master');
    setTimeout(() => inputEl.focus(), 20);
  }

  // --- Global Bindings ---
  els.searchServers.addEventListener('input', renderServerList);
  document.getElementById('btn-new-server').addEventListener('click', () => openServerModal(null));
  document.getElementById('btn-palette').addEventListener('click', openPaletteModal);
  document.getElementById('btn-snippets').addEventListener('click', openSnippetsModal);
  document.getElementById('btn-backup').addEventListener('click', () => openModal('modal-backup'));
  document.getElementById('btn-settings').addEventListener('click', () => {
    populateThemeSelect();
    document.getElementById('s-fontsize').value = String(state.fontSize);
    refreshHostKeysList();
    openModal('modal-settings');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => {
        if (m.id !== 'modal-master' && m.id !== 'modal-hostkey') m.classList.remove('open');
      });
      return;
    }
    const inTerm = Boolean(state.activeSessionId);
    if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === 'P') {
      e.preventDefault();
      openPaletteModal();
    } else if (e.ctrlKey && !e.shiftKey && e.key === ',') {
      e.preventDefault();
      populateThemeSelect();
      refreshHostKeysList();
      openModal('modal-settings');
    } else if (!inTerm && e.ctrlKey && !e.shiftKey && e.key.toUpperCase() === 'N') {
      e.preventDefault();
      openServerModal(null);
    } else if (!inTerm && e.ctrlKey && !e.shiftKey && e.key.toUpperCase() === 'T') {
      e.preventDefault();
      if (state.servers.length > 0) connectServer(state.servers[0]);
    }
  });

  window.addEventListener('resize', () => {
    for (const s of state.sessions.values()) fitAndResize(s);
  });

  // --- Init ---
  async function init() {
    applyTheme(state.themeName);
    populateThemeSelect();
    const prefs = await api.app.getUiPrefs();
    applyI18n(prefs.lang || 'fa');
    document.getElementById('s-lang').value = prefs.lang || 'fa';
    if (els.statusRight) els.statusRight.textContent = 'PersiaSSH v1.0.0';
    await checkStorageLock();
    await refreshServers();
  }

  init().catch((err) => setStatus(err.message || String(err)));
})();
