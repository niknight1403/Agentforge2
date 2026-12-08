import { inspectManifest } from './manifest.mjs';

class ProjektCheck extends HTMLElement {
  connectedCallback() {
    if (this.childElementCount) return;
    const label = document.createElement('label');
    label.textContent = 'Projekt-Check · package.json auswählen ';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    label.append(input);
    const output = document.createElement('pre');
    output.style.whiteSpace = 'pre-wrap';
    output.style.overflowWrap = 'anywhere';
    output.setAttribute('role', 'status');
    this.append(label, output);
    let revision = 0;
    input.addEventListener('change', async () => {
      const current = ++revision;
      const file = input.files[0];
      output.textContent = '';
      if (!file) return;
      if (file.name !== 'package.json' || file.size > 1024 * 1024) {
        output.textContent = 'Bitte eine package.json bis 1 MiB auswählen.';
        return;
      }
      try {
        const { project, scripts } = inspectManifest(await file.text(), 'Lokales Projekt');
        if (revision !== current) return;
        const rows = Object.entries(scripts).map(([name, command]) => name + ': ' + command);
        output.textContent = [project, ...(rows.length ? rows : ['Keine Build- oder Testskripte gefunden.'])].join('\n');
      } catch {
        if (revision === current) output.textContent = 'package.json konnte nicht gelesen werden oder ist ungültig.';
      }
    });
  }
}
customElements.define('villa-projekt-check', ProjektCheck);
