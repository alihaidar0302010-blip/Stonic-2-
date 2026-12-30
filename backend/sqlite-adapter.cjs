// Compatibility adapter for the recovered memory core. Uses the Node runtime's
// SQLite build, so the desktop host and CLI do not need different native addons.
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
let sequence=0;
class Database{
  constructor(file,options={}){this.file=file;this.open=true;this.depth=0;this.db=new DatabaseSync(file,{readOnly:options.readonly===true});}
  exec(sql){this.db.exec(sql);return this;}
  prepare(sql){const raw=this.db.prepare(sql);raw.setAllowBareNamedParameters?.(true);let pluck=false,arrays=false,bound=null;const args=values=>{let v=bound||values;if(v.length===1&&Array.isArray(v[0]))v=v[0];return v;};const convert=row=>{if(!row)return row;const values=Object.values(row);return pluck?values[0]:arrays?values:row;};const statement={run:(...v)=>raw.run(...args(v)),get:(...v)=>convert(raw.get(...args(v))),all:(...v)=>raw.all(...args(v)).map(convert),iterate:function*(...v){for(const row of raw.iterate(...args(v)))yield convert(row);},pluck(value=true){pluck=value;return statement;},raw(value=true){arrays=value;return statement;},bind(...values){bound=values;return statement;},columns:()=>raw.columns?.()||[]};return statement;}
  pragma(sql,{simple=false}={}){const result=this.db.prepare('PRAGMA '+sql).all();return simple?Object.values(result[0]||{})[0]:result;}
  transaction(fn){const owner=this;function run(...args){const nested=owner.depth>0,label='s'+(++sequence);owner.db.exec(nested?'SAVEPOINT '+label:'BEGIN');owner.depth++;try{const result=fn.apply(this,args);owner.db.exec(nested?'RELEASE SAVEPOINT '+label:'COMMIT');return result;}catch(error){try{owner.db.exec(nested?'ROLLBACK TO SAVEPOINT '+label:'ROLLBACK');if(nested)owner.db.exec('RELEASE SAVEPOINT '+label);}catch{}throw error;}finally{owner.depth--;}}run.deferred=run;run.immediate=run;run.exclusive=run;return run;}
  async backup(file){fs.mkdirSync(path.dirname(file),{recursive:true});this.db.exec("VACUUM INTO '"+file.replaceAll("'","''")+"'");return{totalPages:0,remainingPages:0};}
  close(){if(this.open){this.db.close();this.open=false;}}
  get inTransaction(){return this.depth>0;}
  defaultSafeIntegers(){return this;}
}
module.exports=Database;
