export function empfehlung(monat, plaene) {
  if (!Number.isSafeInteger(monat) || monat < 1) return null;
  return plaene.filter(p => ['starter','pro','business'].includes(p.key) &&
    p.kaufbar === true && p.anfragenProMonat >= monat && Number.isFinite(p.preis) && p.preis > 0)
    .sort((a,b) => a.preis-b.preis)[0] || null;
}

if (typeof document !== 'undefined') {
  const feld = document.querySelector('#volumen');
  const info = document.querySelector('#hinweis');
  const link = document.querySelector('#empfehlung');
  let plaene = [];
  function aktualisieren() {
    const n = feld.valueAsNumber;
    const tarif = empfehlung(n, plaene);
    link.href = './registrieren' + (tarif ? '?plan=' + tarif.key : '');
    info.textContent = tarif
      ? tarif.label + ' deckt bis zu ' + tarif.anfragenProMonat + ' Anfragen für ' + tarif.preis + ' € monatlich ab. Sie starten kostenlos und entscheiden später über den Kauf.'
      : !Number.isSafeInteger(n) || n < 1 ? 'Geben Sie eine positive ganze Zahl ein.'
      : 'Für diese Menge ist aktuell kein passender Tarif bestätigt. Der kostenlose Test umfasst 20 Anfragen.';
  }
  feld.addEventListener('input', aktualisieren);
  fetch('./api/plans').then(r => r.ok ? r.json() : null).then(d => {
    if (Array.isArray(d?.plaene)) plaene = d.plaene;
    aktualisieren();
  }).catch(aktualisieren);
}
