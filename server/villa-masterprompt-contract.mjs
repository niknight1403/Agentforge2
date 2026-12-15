/** Shared, side-effect-free contract for newly generated Villa masterprompts. */
import {findSecretInText} from './deep-product-gate.mjs';

export const VILLA_MASTERPROMPT_MAX_LENGTH=6000;
export const VILLA_MASTERPROMPT_SECTIONS=Object.freeze([
 '## 1. Mission & Systemziel',
 '## 2. Verbindliche Architektur & Tech-Stack',
 '## 3. Kernfunktionen & Domain-Logik',
 '## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln',
 '## 5. Autonomer Ausführungsplan (Phasen 1–6)',
 '## 6. Definition of Done (Technische Abnahmekriterien)'
]);

export const VILLA_MASTERPROMPT_INSTRUCTIONS=[
 `Der Masterprompt hat maximal ${VILLA_MASTERPROMPT_MAX_LENGTH} Zeichen, besteht aus genau diesen Überschriften in dieser Reihenfolge und füllt jeden Block mit projektspezifischen Anweisungen:`,
 ...VILLA_MASTERPROMPT_SECTIONS,
 '1: Zielgruppe, Produktnutzen, Rollen und Anbindung an VillaForge Auth, Observability, kostenlose Modellrouten und ggf. Billing. Erfinde keine Freigaben, vorhandenen Systeme oder verfügbaren Fähigkeiten.',
 '2: Konkrete Ordner, Frameworks, Datenbank/Queue nach Bedarf, versionierte REST/OpenAPI- oder WebSocket-Verträge, /healthz und /readyz. Bestehende Architektur erhalten; nicht benötigte Komponenten fachlich begründen.',
 '3: Fachliche Inputs, validierte Zustandsübergänge, Zustandsfehler und überprüfbare Ausgaben; gewähltes Design und Produktanforderungen bleiben verbindlich.',
 '4: Auth/Autorisierung pro Projekt, Eingabeprüfung, Limits, Timeouts, begrenzter exponentieller Backoff, idempotente Checkpoints, Free-Route-LLM-Cascade ohne Paid-Fallback; ohne geeignete Route als BLOCKED melden. Secret-Injection, unbefüllte .env.example, keine Zugangsdaten. Zahlungen und Deployment nur in Sandbox/Test mit Healthchecks; keine externen Schreibaktionen ohne separate Autorisierung. Security-Arbeit nur defensiv, ohne Exploit-Entwicklung, Angriff oder Umgehung.',
 '5: Sechs sequenzielle Phasen mit konkreten Ergebnissen: Architektur/Setup, Backend/Kernlogik, API/Auth/Billing nach Bedarf, zugängliches High-Contrast-Dashboard, Docker/CI/Observability, E2E und begrenzte Fehlerkorrektur.',
 '6: Konkrete Prüfkommandos, HTTP 200 für /healthz, auswertbare Test- und E2E-Nachweise inkl. Negativfällen, mindestens 90 % Coverage der Kernlogik, README und .env.example; Abschluss nur anhand belegter Ergebnisse.'
].join('\n');

/** Returns a normalized prompt only if all six real Markdown blocks are populated. */
export function parseVillaMasterprompt(input){
 if(typeof input!=='string'||input.length>VILLA_MASTERPROMPT_MAX_LENGTH)return null;
 const prompt=input.replace(/\r\n?/g,'\n').trim();
 if(!prompt||findSecretInText(prompt))return null;
 let section=-1,body=[],fence=null;
 const validBody=()=>body.join('\n').replace(/[\s\p{P}\p{S}]/gu,'').length>=20;
 for(const line of prompt.split('\n')){
  const fenceMatch=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if(fence){
   if(fenceMatch&&fenceMatch[1][0]===fence[0]&&fenceMatch[1].length>=fence.length&&!fenceMatch[2].trim())fence=null;
   continue;
  }
  if(fenceMatch){fence=fenceMatch[1];continue;}
  if(/^ {0,3}##(?:\s|$)/.test(line)){
   if(line.trim()!==VILLA_MASTERPROMPT_SECTIONS[section+1]||(section>=0&&!validBody()))return null;
   section++;body=[];
  }else if(section>=0)body.push(line);
 }
 return !fence&&section===VILLA_MASTERPROMPT_SECTIONS.length-1&&validBody()?prompt:null;
}
