const API = 'http://127.0.0.1:8000';

export async function loadRoles() {
  const response = await fetch(`${API}/roles`);
  if (!response.ok) {
    throw new Error('Could not load roles.');
  }
  return response.json();
}

export async function createRole(name, description) {
  const response = await fetch(`${API}/roles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create role.');
  }
  return body;
}

export async function setRoleStatus(id, status) {
  const response = await fetch(`${API}/roles/${id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not update role status.');
  }
  return body;
}

export async function loadActiveRoles() {
  const response = await fetch(`${API}/roles?active_only=true`);
  if (!response.ok) {
    throw new Error('Could not load roles.');
  }
  return response.json();
}

export async function loadSchemas() {
  const response = await fetch(`${API}/schemas`);
  if (!response.ok) {
    throw new Error('Could not load schemas.');
  }
  return response.json();
}

export async function loadStoreUsers(storeId) {
  const response = await fetch(`${API}/stores/${storeId}/users`);
  if (!response.ok) {
    throw new Error('Could not load store users.');
  }
  return response.json();
}

export async function createStoreUser(storeId, email, password, role) {
  const response = await fetch(`${API}/stores/${storeId}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, role }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create store user.');
  }
  return body;
}

export async function setStoreUserStatus(storeId, userId, status) {
  const response = await fetch(`${API}/stores/${storeId}/users/${userId}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not update store user status.');
  }
  return body;
}
