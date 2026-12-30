// Public project references only. No chat history, credentials or inferred task results.
export const repositories=[
  {
    "name": "Agenten-Villa",
    "repo": "villaforge-agenten-villa",
    "sha": "e1fe66d796df825908458c50b8b8f014b8774eaa"
  },
  {
    "name": "Ableton Push Software",
    "repo": "villaforge-ableton-push-software",
    "sha": "5dd9cc842b302e8e1b53cd54801ba096c21023ff"
  },
  {
    "name": "Comedy Mashup Abend",
    "repo": "villaforge-comedy-mashup-abend",
    "sha": "4773f052decc3d8c8f9031f15c7ba7012188f98d"
  },
  {
    "name": "Tarnsoftware",
    "repo": "villaforge-tarnsoftware",
    "sha": "a0925828af8ae0a392ffa865f5558c381f4927ce"
  },
  {
    "name": "QuantumVault",
    "repo": "villaforge-villa-19-quantumvault-secure-autonomous-",
    "sha": "2942ec35f58aa10d87d88bdcff95ac324693fcc4"
  },
  {
    "name": "AGI-Agenten-Villa",
    "repo": "villaforge-agi-agenten-villa",
    "sha": "efb556280d93c4745f3fbf16c0a602b7af5a3f5a"
  },
  {
    "name": "AutoMonetize AI Marketplace",
    "repo": "villaforge-automonetize-ai-marketplace",
    "sha": "c2ac88c711a7a35f0b95a7cb9dd101796e4a8722"
  },
  {
    "name": "Design Lab",
    "repo": "villaforge-design-lab",
    "sha": "151e7c3cbc48fd3342ea8652275a2be7c88ff849"
  },
  {
    "name": "Werkzeug-Schmiede",
    "repo": "villaforge-werkzeug-schmiede",
    "sha": "82872f4abff2334dd23c1e0d86740264b882ca35"
  },
  {
    "name": "Test-Villa",
    "repo": "villaforge-test-villa",
    "sha": "8541d549e31dc50676fd7fe2cbece74f7816f07f"
  },
  {
    "name": "Villa",
    "repo": "villaforge-villa",
    "sha": "fe4043b02327849624da38aaf0732259aefaaff2"
  },
  {
    "name": "Autonomous Revenue Engine",
    "repo": "villaforge-autonomous-revenue-engine-target-7k-eur-",
    "sha": "31ae612744fda34c703b55032cc17784adac8d9d"
  },
  {
    "name": "NexusSphere",
    "repo": "villaforge-nexussphere",
    "sha": "3f4fe4511c2c34ca74ef511ffa12ec4d1d77c8ca"
  },
  {
    "name": "Deep · Mobile Web-App",
    "repo": "villaforge-deep-entwickle-eine-mobile-web-app-mit-l",
    "sha": "66a1bb8ad167c44cc049c8a32713d91e95d232a7"
  },
  {
    "name": "VillaForge AI Companion",
    "repo": "villaforge-villaforge-ai-companion",
    "sha": "cf0861c2a17d517109d51086a1b3849eae261661"
  },
  {
    "name": "NexusCore",
    "repo": "villaforge-nexuscore",
    "sha": "c58fc18e25bb442322737fa6402ad5694910b3f6"
  },
  {
    "name": "Deep · MyBabes",
    "repo": "villaforge-deep-bitte-erstelle-eine-app-exakt-wie-a",
    "sha": "665512d675b6493f89960e135a6488489914c4e2"
  },
  {
    "name": "Deep · MiniTasks Live",
    "repo": "villaforge-deep-entwickle-minitasks-live-eine-sehr-",
    "sha": "93784c12969aa3c6ed99f08ccf31ce3569c84b20"
  }
];

export function attachRepositories(db,owner,insertAgent,entries=repositories){
 if(!Number.isSafeInteger(owner)||owner<1)throw Error('Missing Villa owner');
 db.exec(`CREATE TABLE IF NOT EXISTS deep_villa_owners (
  villa_id INTEGER PRIMARY KEY,owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS villa_sources (
  repo TEXT PRIMARY KEY,revision TEXT NOT NULL,villa_id INTEGER NOT NULL UNIQUE);`);
 const result={created:0,existing:0,conflicts:0};
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const {name,repo,sha} of entries){
   if(!/^villaforge-[a-z0-9-]+$/.test(repo)||!/^[a-f0-9]{40}$/.test(sha)||!name.trim())throw Error('Invalid Villa source');
   const url='https://github.com/niknight1403/'+repo;
   const prior=db.prepare('SELECT villa_id FROM villa_sources WHERE repo=?').get(repo);
   if(prior){result.existing++;continue;}
   if(db.prepare('SELECT 1 FROM villas WHERE lower(trim(name))=lower(?) OR instr(idea,?)>0').get(name,url+'/')){
    result.conflicts++;continue;
   }
   const t=Date.now();
   const id=Number(db.prepare("INSERT INTO villas(name,idea,status,autonomy,mode,created_at,updated_at) VALUES(?,?,'PAUSED',0,'ANALYZE',?,?)")
    .run(name,'GitHub-Projekt · '+name+' · Quelle: '+url+'/tree/'+sha+' · Verknüpft, kein lokaler Checkout.',t,t).lastInsertRowid);
   db.prepare('INSERT INTO deep_villa_owners(villa_id,owner_user_id,created_at) VALUES(?,?,?)').run(id,owner,t);
   db.prepare('INSERT INTO villa_sources(repo,revision,villa_id) VALUES(?,?,?)').run(repo,sha,id);
   insertAgent(id,'DeepAgent','ROOT',null,1);
   result.created++;
  }
  db.exec('COMMIT');
  return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
