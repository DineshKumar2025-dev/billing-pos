const API = 'http://127.0.0.1:8000';

export async function loadStores() {
  const response = await fetch(`${API}/stores`);
  if (!response.ok) {
    throw new Error('Could not load stores.');
  }
  return response.json();
}

export async function createStore(name, organizationId, branch) {
  const response = await fetch(`${API}/stores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      organization_id: organizationId,
      ...branch,
    }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create store.');
  }
  return body;
}

export async function updateStore(id, name, organizationId) {
  const response = await fetch(`${API}/stores/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, organization_id: organizationId }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not update store.');
  }
  return body;
}

export async function deleteStore(id) {
  const response = await fetch(`${API}/stores/${id}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 204) {
    let detail = 'Could not delete store.';
    try {
      const body = await response.json();
      detail = body.detail || detail;
    } catch (err) {
      detail = 'Could not delete store.';
    }
    throw new Error(detail);
  }
}

export async function loadStore(id) {
  const response = await fetch(`${API}/stores/${id}`);
  if (!response.ok) {
    throw new Error('Could not load store.');
  }
  return response.json();
}

export async function createStoreAdmin(storeId, email, password) {
  const response = await fetch(`${API}/stores/${storeId}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, role: 'admin' }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create store admin.');
  }
  return body;
}

export async function loadStoreAdmins(storeId) {
  const response = await fetch(`${API}/stores/${storeId}/users?role=admin`);
  if (!response.ok) {
    throw new Error('Could not load store admins.');
  }
  return response.json();
}
