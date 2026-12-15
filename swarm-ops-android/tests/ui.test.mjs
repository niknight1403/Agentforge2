import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = name => readFileSync(new URL("../app/src/main/assets/" + name, import.meta.url), "utf8");
test("all application element IDs still exist exactly once", () => {
  const html = read("index.html"), js = read("app.mjs");
  const ids = new Set([...js.matchAll(/el\("([^"]+)"\)/g)].map(m => m[1]));
  for (const id of ["job-start","job-type","refresh"]) ids.add(id);
  for (const id of ids) assert.equal([...html.matchAll(new RegExp('id="' + id + '"', "g"))].length, 1, id);
});
test("observer disclosure and accessibility remain explicit", () => {
  const html = read("index.html"), css = read("style.css");
  assert.match(html, /Lesemodus · keine Agentensteuerung/);
  assert.match(html, /Keine Live-Telemetrie/);
  assert.match(html, /aria-hidden="true"/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /focus-visible/);
  assert.match(html, /connect-src 'self'/);
});
