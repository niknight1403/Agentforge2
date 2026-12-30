import {DatabaseSync,backup} from 'node:sqlite';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {mkdir,mkdtemp,readdir,readFile,writeFile,rename,rm,lstat} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {promisify} from 'node:util';
import {gzip,gunzip} from 'node:zlib';
import {tmpdir} from 'node:os';
const pack=promisify(gzip),unpack=promisify(gunzip);
const MB=1024*1024,MAX=64*MB,CHUNK=512*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const valid=p=>p==='hub.sqlite'||(p.startsWith('workspace/')&&!p.includes('\\')&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'));
const skipped=new Set(['node_modules','.git','.gradle','__pycache__','.cache']);
export async function collect(db,root){
 const temp=await mkdtemp(join(tmpdir(),'vf-snapshot-'));
 const parts=[],index=[];let total=0;
 async function append(file,path){
  const before=await lstat(file);
  if(!before.isFile()||!valid(path)||total+before.size>MAX||index.length>=30000)throw Error('Storage limit or invalid file');
  const bytes=await readFile(file);
  const after=await lstat(file);
  if(after.ino!==before.ino||after.mtimeMs!==before.mtimeMs||before.size!==bytes.length)throw Error('Concurrent modification');
  index.push([path,bytes.length,before.mode&0o100]);parts.push(bytes);total+=bytes.length;
 }
 async function walk(rel){
  const entries=await readdir(join(root,rel),{withFileTypes:true});
  for(const entry of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   const p=rel+'/'+entry.name;
   if(entry.isDirectory()){if(!skipped.has(entry.name)&&!entry.name.startsWith('.source-'))await walk(p);}
   else if(entry.isFile()&&!/^\.env($|\.)|\.(pem|key|keystore|jks)$/i.test(entry.name))await append(join(root,p),p);
  }
 }
 try{
  const path=join(temp,'copy.sqlite');
  await backup(db,path);
  await append(path,'hub.sqlite');
  await walk('workspace');
  const header=Buffer.from(JSON.stringify(index)+'\n');
  if(header.length>4*MB)throw Error('Manifest too large');
  return {bytes:Buffer.concat([header,...parts]),files:index.length-1};
 }finally{await rm(temp,{recursive:true,force:true});}
}
export async function seal(bytes,key){
 const nonce=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key,nonce);
 const compressed=await pack(bytes,{level:3});
 if(compressed.length>32*MB)throw Error('Archive too large');
 return Buffer.concat([nonce,cipher.update(compressed),cipher.final(),cipher.getAuthTag()]);
}
export async function restore(data,key,root){
 const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
 decipher.setAuthTag(data.subarray(-16));
 const raw=await unpack(Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()]),{maxOutputLength:MAX+4*MB});
 const end=raw.indexOf(10);
 if(end<0||end>4*MB)throw Error('Invalid header');
 const index=JSON.parse(raw.subarray(0,end));
 if(index[0]?.[0]!=='hub.sqlite'||index.length>30000)throw Error('Invalid snapshot');
 const temp=await mkdtemp(join(dirname(root),'.restore-'));
 let pos=end+1;
 try{
  await mkdir(join(temp,'workspace'));
  for(const [p,size,exec] of index){
   if(!valid(p)||!Number.isSafeInteger(size)||size<0||pos+size>raw.length)throw Error('Invalid file');
   const file=join(temp,p);
   await mkdir(dirname(file),{recursive:true});
   await writeFile(file,raw.subarray(pos,pos+size),{flag:'wx',mode:exec?0o700:0o600});pos+=size;
  }
  if(pos!==raw.length)throw Error('Invalid length');
  const check=new DatabaseSync(join(temp,'hub.sqlite'),{readOnly:true});
  try{if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Corrupt SQLite');
   check.prepare('SELECT id FROM villas LIMIT 1').get();
  }finally{check.close();}
  await rename(temp,root);
  return {digest:hash(raw),files:index.length-1};
 }finally{await rm(temp,{recursive:true,force:true});}
}

export async function connectStorage(){
 const postgres=(await import('postgres')).default;
 const uri=new URL(process.env.VF_STORAGE_URL);
 const key=Buffer.from(process.env.VF_STORAGE_KEY||'','hex');
 delete process.env.VF_STORAGE_URL;delete process.env.VF_STORAGE_KEY;
 if(key.length!==32||!uri.hostname.endsWith('.neon.tech')||uri.protocol!=='postgresql:')throw Error('Storage config invalid');
 const sql=postgres({host:uri.hostname,database:uri.pathname.slice(1),username:decodeURIComponent(uri.username),password:decodeURIComponent(uri.password),
   ssl:{rejectUnauthorized:true},max:1,connect_timeout:15,idle_timeout:4,prepare:false,onnotice:()=>{}});
 const root=join(tmpdir(),'villaforge-cloud-v1');
 process.env.VF_DB=join(root,'hub.sqlite');process.env.VF_WORKSPACE=join(root,'workspace');
 await sql`CREATE TABLE IF NOT EXISTS vf_snapshots (rev bigint PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), files integer NOT NULL, bytes integer NOT NULL)`;
 await sql`CREATE TABLE IF NOT EXISTS vf_blocks (rev bigint REFERENCES vf_snapshots(rev) ON DELETE CASCADE, part integer, data bytea NOT NULL, PRIMARY KEY(rev,part))`;
 let digest='',rev=0;
 const status={enabled:true,revision:0,files:0,state:'empty'};
 const [row]=await sql`SELECT * FROM vf_snapshots ORDER BY rev DESC LIMIT 1`;
 if(row){
  const blocks=await sql`SELECT data FROM vf_blocks WHERE rev=${row.rev} ORDER BY part`;
  const data=Buffer.concat(blocks.map(x=>x.data));
  if(data.length!==row.bytes)throw Error('Incomplete backup');
  const result=await restore(data,key,root);
  digest=result.digest;rev=Number(row.rev);
  Object.assign(status,{revision:rev,files:result.files,state:'restored',savedAt:row.created_at});
  console.log('VF_STORAGE_RESTORED',rev,result.files);
 }else{
  await mkdir(root,{mode:0o700});await mkdir(join(root,'workspace'));
 }
 let pending;
 async function save(db){
  const {bytes,files}=await collect(db,root);
  const next=hash(bytes);
  if(next===digest){status.state='synced';return;}
  const data=await seal(bytes,key);
  const nextRev=rev+1;
  await sql.begin(async tx=>{
   await tx`LOCK TABLE vf_snapshots IN EXCLUSIVE MODE`;
   const [latest]=await tx`SELECT COALESCE(max(rev),0) AS n FROM vf_snapshots`;
   if(Number(latest.n)!==rev)throw Error('Cloud revision conflict');
   await tx`INSERT INTO vf_snapshots(rev,files,bytes) VALUES(${nextRev},${files},${data.length})`;
   for(let p=0;p<data.length;p+=CHUNK){
    await tx`INSERT INTO vf_blocks(rev,part,data) VALUES(${nextRev},${p/CHUNK},${data.subarray(p,p+CHUNK)})`;
   }
   await tx`DELETE FROM vf_snapshots WHERE rev < ${nextRev-1}`;
  });
  digest=next;rev=nextRev;
  Object.assign(status,{revision:rev,files,state:'synced',savedAt:new Date()});
  console.log('VF_STORAGE_SAVED',rev,files,data.length);
 }
 const flush=db=>pending??=save(db).catch(e=>{
  status.state='error';console.error('VF_STORAGE_FAILED',String(e.code||e.name).slice(0,25));
 }).finally(()=>{pending=null;});
 return {flush,status,async close(db){await pending;await flush(db);await sql.end({timeout:2});}};
}
