// Explicit selection only. Never traverse a checkout or follow a symlink.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fail, isObject } from './registry.mjs';
import { assertPublicText } from './security.mjs';
import { makeRedactor } from './registry.mjs';

const allowed = /\.(?:md|txt|rst|js|mjs|cjs|ts|tsx|jsx|py|java|kt|go|rs|c|h|cpp|css|html)$/i;
const blocked = /(?:^|[-_.])(?:credentials?|secrets?|config|settings|auth|keystore|passwords?|tokens?|private)(?:$|[-_.])/i;
const maxBytes = 131072;

function readSelected(root, relative, remaining) {
  if (typeof relative !== 'string' || relative.length > 240 || !allowed.test(relative)) fail('FILE_POLICY');
  let current = root;
  for (const part of relative.split('/')) {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(part) || blocked.test(part) ||
        ['node_modules','vendor','dist','build'].includes(part)) fail('FILE_POLICY');
    current = join(current,part);
    if (lstatSync(current).isSymbolicLink()) fail('FILE_POLICY');
  }
  const fd = openSync(current,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > remaining || realpathSync(current) !== current) fail('FILE_POLICY');
    const bytes = Buffer.alloc(remaining+1);
    let used=0;
    while (used < bytes.length) {
      const n = readSync(fd,bytes,used,bytes.length-used,null);
      if (!n) break;
      used+=n;
    }
    if (used > remaining || bytes.subarray(0,used).includes(0)) fail('FILE_POLICY');
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,used));
  } finally { closeSync(fd); }
}

// The trusted caller supplies the root and the exact list, never a model response.
export function selectedInput(req, root, files, env=process.env) {
  if (!isObject(req) || req.mode !== 'fan_out_map_reduce' || req.publicInput === true ||
      Object.hasOwn(req,'prompt') || !Array.isArray(files) || !files.length ||
      files.length>32 || new Set(files).size!==files.length || !root) fail('FILE_POLICY');
  const base = realpathSync(root);
  const redact = makeRedactor([],env);
  let remaining=maxBytes;
  const parts=files.map((file,index)=>{
    const value=readSelected(base,file,remaining);
    remaining-=Buffer.byteLength(value);
    assertPublicText(value,redact,maxBytes);
    return JSON.stringify({fileIndex:index,content:value});
  });
  const prompt = parts.join('\n');
  if (Buffer.byteLength(prompt)>maxBytes) fail('FILE_POLICY');
  return {...req,prompt};
}
