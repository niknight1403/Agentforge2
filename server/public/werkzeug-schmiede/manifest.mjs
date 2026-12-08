// Manifestprüfung aus niknight1403/villaforge-werkzeug-schmiede @ ec66f36.
export function inspectManifest(text, fallbackName) {
  const pkg = JSON.parse(text);
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new Error('Ungültiges Manifest');
  const scripts = pkg.scripts ?? {};
  if (typeof scripts !== 'object' || Array.isArray(scripts)) throw new Error('Ungültige Skriptliste');
  return {
    project: typeof pkg.name === 'string' && pkg.name ? pkg.name : fallbackName,
    scripts: Object.fromEntries(Object.entries(scripts).filter(
      ([name, command]) => /^(build|test)(:|$)/.test(name) && typeof command === 'string'
    )),
  };
}
