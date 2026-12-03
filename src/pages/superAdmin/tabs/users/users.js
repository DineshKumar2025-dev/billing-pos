const API = 'http://127.0.0.1:8000';

export async function loadUsers() {
  const response = await fetch(`${API}/users`);
  if (!response.ok) {
    throw new Error('Could not load users.');
  }
  return response.json();
}

export async function createUser(email, password, role) {
  const response = await fetch(`${API}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, role }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create user.');
  }
  return body;
}

export async function resetUserPassword(id, password) {
  const response = await fetch(`${API}/users/${id}/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not reset password.');
  }
  return body;
}

export async function loadUser(id) {
  const response = await fetch(`${API}/users/${id}`);
  if (!response.ok) {
    throw new Error('Could not load user.');
  }
  return response.json();
}

export async function setUserStatus(id, status) {
  const response = await fetch(`${API}/users/${id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not update user status.');
  }
  return body;
}
