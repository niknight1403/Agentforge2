import { randomBytes, scryptSync } from 'node:crypto';
import { db, now } from './db.mjs';

/**
 * Erstellt den initialen Superadmin ausschliesslich mit explizit gesetzten
 * Deployment-Secrets. Bestehende Passwoerter werden bei Neustarts nie ersetzt.
 */
export function ensureSuperadmin() {
  const email = String(process.env.VF_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.VF_ADMIN_PASSWORD || '');
  if (!email || !password) {
    const hasUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get().count > 0;
    if (process.env.NODE_ENV === 'production' && !hasUsers) {
      throw new Error('Production-Start ohne Nutzer blockiert: VF_ADMIN_EMAIL und VF_ADMIN_PASSWORD muessen fuer den Erststart gesetzt sein.');
    }
    return null;
  }
  const emailInvalid = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const passwordTooShort = password.length < 12;
  if (emailInvalid || passwordTooShort) {
    // Never let invalid bootstrap values implicitly enable anonymous access.
    if (process.env.NODE_ENV === 'production' && !db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
      throw new Error('Production-Start ohne Nutzer blockiert: Admin-Konfiguration ungueltig.');
    }
    // Keine Secrets/Passwoerter loggen.
    const reasons = [
      emailInvalid && 'VF_ADMIN_EMAIL hat ein ungueltiges Format',
      passwordTooShort && 'VF_ADMIN_PASSWORD ist kuerzer als 12 Zeichen',
    ].filter(Boolean).join('; ');
    console.warn(
      `[seed] WARN: Admin-Bootstrap uebersprungen, da ${reasons}. ` +
        'Kein neuer Admin wurde angelegt; bestehende User bleiben benutzbar. ' +
        'Setze eine gueltige VF_ADMIN_EMAIL und ein >=12 Zeichen langes VF_ADMIN_PASSWORD, um den Admin zu bootstrappen.'
    );
    return null;
  }

  const t = now();
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (existing) {
    db.prepare(`
      UPDATE users
      SET role = 'SUPERADMIN', is_unlimited = 1, token_budget = 'UNLIMITED', updated_at = ?
      WHERE id = ?
    `).run(t, existing.id);
  } else {
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(password, salt, 64, { N: 16384 }).toString('hex');
    const pwhash = `scrypt$16384$${salt}$${hash}`;
    db.prepare(`
      INSERT INTO users (email, role, plan, is_unlimited, token_budget, pwhash, password_hash, tokens_used, tokens_reset_at, created_at, updated_at)
      VALUES (?, 'SUPERADMIN', 'elite', 1, 'UNLIMITED', ?, ?, 0, ?, ?, ?)
    `).run(email, pwhash, pwhash, t, t, t);
  }
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email);
}

if (process.argv[1]?.endsWith('seed.mjs')) {
  const admin = ensureSuperadmin();
  console.log(admin ? '[seed] Superadmin aus Deployment-Secrets initialisiert.' : '[seed] Kein Admin angelegt: VF_ADMIN_EMAIL/VF_ADMIN_PASSWORD fehlen.');
}
