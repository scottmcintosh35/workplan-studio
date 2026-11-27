// UI identity resolution never grants task permissions.
window.PlannerDirectory = (() => {
  const normalize = value => String(value ?? '').trim().toLowerCase();
  const labels = new Map(), aliases = new Map();
  return {
    update(people, configured) {
      labels.clear(); aliases.clear();
      const owners = new Map();
      for (const person of people) {
        const key = normalize(person.account), label = normalize(person.label);
        if (!key) continue;
        labels.set(key, person.label || person.account);
        owners.set(label, owners.has(label) ? null : key);
      }
      for (const [label, key] of owners) {
        if (label && key && !labels.has(label)) aliases.set(label, key);
      }
      for (const [source, target] of Object.entries(configured)) {
        const alias = normalize(source), key = normalize(target);
        if (alias && labels.has(key) && !labels.has(alias)) aliases.set(alias, key);
      }
    },
    key(value) { const key = normalize(value); return aliases.get(key) || key; },
    label(value) { return labels.get(this.key(value)); }
  };
})();
