const API = 'http://127.0.0.1:8000';

export async function loadOrganizations() {
  const response = await fetch(`${API}/organizations`);
  if (!response.ok) {
    throw new Error('Could not load organizations.');
  }
  return response.json();
}

export async function createOrganization(name, email, schemaName) {
  const response = await fetch(`${API}/organizations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, schema_name: schemaName }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not create organization.');
  }
  return body;
}

export function schemaFromName(name) {
  let slug = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug || /^[0-9]/.test(slug)) {
    slug = slug ? `store_${slug}` : '';
  }
  return slug.slice(0, 63);
}

export async function updateOrganization(id, name, email) {
  const response = await fetch(`${API}/organizations/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.detail || 'Could not update organization.');
  }
  return body;
}

export async function loadOrganization(id) {
  const response = await fetch(`${API}/organizations/${id}`);
  if (!response.ok) {
    throw new Error('Could not load organization.');
  }
  return response.json();
}

export function formatCreated(value) {
  if (!value) {
    return '';
  }
  return String(value).replace('T', ' ').slice(0, 16);
}
