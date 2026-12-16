(() => {
  const config = window.APP_CONFIG || {};
  const storageKey = 'aula-abierta-session';
  const $ = (selector) => document.querySelector(selector);
  const state = { items: [], nextToken: null, category: '' };
  const session = () => {
    try { return JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { return null; }
  };
  const notice = (message, error = false) => {
    const box = $('#notice');
    box.textContent = message;
    box.classList.toggle('error', error);
    box.hidden = false;
    window.setTimeout(() => { box.hidden = true; }, 5500);
  };
  const api = async (path, options = {}) => {
    const token = session()?.idToken;
    const response = await fetch(`${config.apiUrl}${path}`, {
      ...options,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}), ...(options.headers || {}) },
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(data?.error || `La solicitud falló (${response.status}).`);
    return data;
  };
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const date = (value) => new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  const dateInput = (value) => {
    const parsed = new Date(value);
    return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  function renderAccount() {
    const user = session();
    $('#account').innerHTML = user
      ? `<span class="muted">${safe(user.email)}</span><button class="button button-quiet" id="signOut">Salir</button>`
      : '<button class="button button-quiet" id="signIn">Iniciar sesión</button>';
    $('#signIn')?.addEventListener('click', () => $('#authDialog').showModal());
    $('#signOut')?.addEventListener('click', () => { localStorage.removeItem(storageKey); renderAccount(); renderWorkshops(); $('#gestion').hidden = true; $('#manageLink').hidden = true; });
    const groups = user?.groups || [];
    const admin = groups.includes('admins');
    $('#gestion').hidden = !admin;
    $('#manageLink').hidden = !admin;
  }

  function renderWorkshops() {
    const items = state.items;
    if (!items.length) {
      $('#workshops').innerHTML = '<p class="muted">Todavía no hay talleres publicados.</p>';
      return;
    }
    $('#workshops').innerHTML = items.map((item) => `
      <article class="workshop-card">
        <span class="category">${safe(item.category)}</span>
        <h3>${safe(item.name)}</h3>
        <p>${safe(item.description)}</p>
        <div class="meta"><span>${safe(item.location)}</span><span>${date(item.startAt)}</span><span>${Math.max(0, item.capacity - item.registeredCount)} cupos</span></div>
        <div class="card-actions">${session() ? `<button class="button" data-register="${safe(item.id)}">Inscribirme</button>` : '<button class="button" data-sign-in>Inicia sesión para inscribirte</button>'}${session()?.groups?.includes('admins') ? ` <button class="button button-quiet" data-edit="${safe(item.id)}">Editar</button> <button class="button button-quiet" data-cancel="${safe(item.id)}">Cancelar</button>` : ''}</div>
      </article>`).join('');
    document.querySelectorAll('[data-register]').forEach((button) => button.addEventListener('click', async () => {
      try { await api(`/workshops/${encodeURIComponent(button.dataset.register)}/register`, { method: 'POST', body: '{}' }); notice('Tu inscripción quedó confirmada.'); await loadWorkshops(); }
      catch (error) { notice(error.message, true); }
    }));
    document.querySelectorAll('[data-cancel]').forEach((button) => button.addEventListener('click', async () => {
      if (!window.confirm('¿Cancelar este taller?')) return;
      try { await api(`/workshops/${encodeURIComponent(button.dataset.cancel)}`, { method: 'DELETE' }); notice('Taller cancelado.'); await loadWorkshops(); }
      catch (error) { notice(error.message, true); }
    }));
    document.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => {
      const item = state.items.find((workshop) => workshop.id === button.dataset.edit);
      if (!item) return;
      const form = $('#workshopForm');
      form.elements.name.value = item.name;
      form.elements.category.value = item.category;
      form.elements.location.value = item.location;
      form.elements.capacity.value = item.capacity;
      form.elements.startAt.value = dateInput(item.startAt);
      form.elements.endAt.value = dateInput(item.endAt);
      form.elements.description.value = item.description;
      form.dataset.editId = item.id;
      $('#workshopFormTitle').textContent = 'Editar taller';
      $('#saveWorkshop').textContent = 'Guardar cambios';
      $('#cancelEdit').hidden = false;
      $('#gestion').scrollIntoView({ behavior: 'smooth' });
    }));
    document.querySelectorAll('[data-sign-in]').forEach((button) => button.addEventListener('click', () => $('#authDialog').showModal()));
  }

  async function loadWorkshops(append = false) {
    try {
      const params = new URLSearchParams({ limit: '12' });
      if (state.category) params.set('category', state.category);
      if (append && state.nextToken) params.set('nextToken', state.nextToken);
      const result = await api(`/workshops?${params}`);
      state.items = append ? [...state.items, ...result.items] : result.items;
      state.nextToken = result.nextToken;
      renderWorkshops();
      $('#loadMore').hidden = !state.nextToken;
      const categories = [...new Set(state.items.map((item) => item.category))];
      const current = $('#categoryFilter').value;
      $('#categoryFilter').innerHTML = '<option value="">Todas</option>' + categories.map((name) => `<option value="${safe(name)}">${safe(name)}</option>`).join('');
      $('#categoryFilter').value = current;
    } catch (error) {
      $('#workshops').innerHTML = `<p class="muted">No fue posible cargar los talleres. Revisa la configuración de la API. (${safe(error.message)})</p>`;
    }
  }

  async function authenticate(email, password) {
    const response = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' },
      body: JSON.stringify({ AuthFlow: 'USER_PASSWORD_AUTH', ClientId: config.clientId, AuthParameters: { USERNAME: email, PASSWORD: password } }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'No se pudo iniciar sesión.');
    const idToken = body.AuthenticationResult.IdToken;
    const claims = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const user = { idToken, email: claims.email || email, groups: claims['cognito:groups'] || [] };
    localStorage.setItem(storageKey, JSON.stringify(user));
    return user;
  }

  $('#authForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await authenticate(values.email, values.password);
      $('#authDialog').close();
      event.currentTarget.reset();
      renderAccount();
      await loadWorkshops();
      notice('Sesión iniciada.');
    } catch (error) { notice(error.message, true); }
  });
  $('#workshopForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const iso = (value) => new Date(value).toISOString();
    try {
      const editId = event.currentTarget.dataset.editId;
      await api(editId ? `/workshops/${encodeURIComponent(editId)}` : '/workshops', {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify({ ...form, capacity: Number(form.capacity), startAt: iso(form.startAt), endAt: iso(form.endAt) }),
      });
      clearEditMode();
      event.currentTarget.reset();
      notice(editId ? 'Cambios guardados.' : 'Taller publicado.');
      await loadWorkshops();
    } catch (error) { notice(error.message, true); }
  });
  function clearEditMode() {
    const form = $('#workshopForm');
    delete form.dataset.editId;
    $('#workshopFormTitle').textContent = 'Crear un taller';
    $('#saveWorkshop').textContent = 'Publicar taller';
    $('#cancelEdit').hidden = true;
  }
  $('#cancelEdit').addEventListener('click', () => { $('#workshopForm').reset(); clearEditMode(); });
  $('#categoryFilter').addEventListener('change', async (event) => { state.category = event.target.value; state.items = []; state.nextToken = null; await loadWorkshops(); });
  $('#loadMore').addEventListener('click', () => loadWorkshops(true));

  renderAccount();
  if (!config.apiUrl || config.apiUrl.includes('YOUR_')) {
    $('#workshops').innerHTML = '<p class="muted">La interfaz está lista. Despliega la infraestructura y ejecuta deploy-frontend.ps1 para conectar la API.</p>';
  } else loadWorkshops();
})();
