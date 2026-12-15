import { readFileSync, writeFileSync } from 'node:fs';
import { render } from './render.mjs';
const {title,items}=JSON.parse(readFileSync('list.json','utf8'));
writeFileSync('index.html',render(title,items));
