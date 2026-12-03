let depth = 0;
const listeners = new Set<() => void>();

function publish() {
  listeners.forEach(listener => listener());
}

export function subscribeSyncActivity(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function syncActivity() {
  return depth > 0;
}

export function beginSyncActivity() {
  depth += 1;
  if (depth === 1) {
    publish();
  }
}

export function endSyncActivity() {
  depth = Math.max(0, depth - 1);
  if (depth === 0) {
    publish();
  }
}
