// Doble de chrome.storage.session: guarda copias, como el almacenamiento real.
function fakeSession() {
  const data = new Map();
  const listeners = [];
  return {
    data,
    onChanged: { addListener: (fn) => listeners.push(fn) },
    get: async (key) => (data.has(key) ? { [key]: structuredClone(data.get(key)) } : {}),
    set: async (values) => {
      const changes = {};
      for (const [key, value] of Object.entries(values)) {
        changes[key] = { oldValue: data.get(key), newValue: structuredClone(value) };
        data.set(key, structuredClone(value));
      }
      listeners.forEach((fn) => fn(changes, 'session'));
    },
    remove: async (key) => {
      const changes = { [key]: { oldValue: data.get(key) } };
      data.delete(key);
      listeners.forEach((fn) => fn(changes, 'session'));
    },
  };
}

module.exports = { fakeSession };
