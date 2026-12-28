// Seat finder. Pure functions: rules choose the seats, so a suggestion can never contain an occupied one.
const roomGap=(a,kind)=>{const F=FLOORS[a.f];let m=1e9;for(const r of F.rooms){if(r[5]!==kind)continue;const [x0,z0]=F.m(r[0],r[1]),[x1,z1]=F.m(r[2],r[3]);m=Math.min(m,Math.hypot(Math.max(x0-a.x,0,a.x-x1),Math.max(z0-a.z,0,a.z-z1)))}return m};
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
// want: {n, where:'any'|'n1'|'n1|Zone 3', pattern:'together'|'facing'|'row', near:'any'|'meeting'|'team', team}; get(k) returns the seat record
function suggestSeats(want,get){
 const inside=a=>want.where==='any'||want.where===a.f||want.where===a.f+'|'+a.zone,free=LIST.filter(a=>inside(a)&&get(a.k).s==='vacant');
 const mates=want.near==='team'&&want.team?LIST.filter(a=>get(a.k).t.toLowerCase()===want.team.toLowerCase()&&get(a.k).s!=='vacant'):[];
 const pull=a=>want.near==='meeting'?roomGap(a,'meet'):mates.length?Math.min(...mates.filter(b=>b.f===a.f).map(b=>gap(a,b)),60):0;
 const out=[];
 for(const f of ['n1','n2']){let V=free.filter(a=>a.f===f);if(V.length<want.n)continue;
  const has=new Set(V.map(a=>a.k)),paired=V.filter(a=>has.has(a.mate));if(want.pattern==='facing'&&paired.length>=want.n+want.n%2)V=paired;
  const cost=(a,b)=>gap(a,b)*(want.pattern==='facing'&&a.mate===b.k?.2:1)+(want.pattern==='row'&&a.run!==b.run?7:0);
  for(const s of V){const set=[s],left=new Set(V);left.delete(s);const sum=new Map(V.map(a=>[a,cost(s,a)]));
   const add=b=>{set.push(b);left.delete(b);for(const a of left)sum.set(a,sum.get(a)+cost(b,a))};
   while(set.length<want.n){const m=want.pattern==='facing'&&[...left].find(a=>a.mate===set[set.length-1].k&&!set.slice(0,-1).some(c=>c.mate===set[set.length-1].k));
    let best=m;if(!best){let q=1e9;for(const a of left){const c=sum.get(a)/set.length+pull(a)*.35;if(c<q){q=c;best=a}}}add(best)}
   let t=0,c=0,w=0;for(let i=0;i<set.length;i++)for(let j=0;j<i;j++){t+=cost(set[i],set[j]);w=Math.max(w,gap(set[i],set[j]));c++}
   out.push({f,set,wide:w,score:(c?t/c:0)+set.reduce((x,a)=>x+pull(a),0)/set.length*.5})}}
 out.sort((a,b)=>a.score-b.score);const keep=[];
 for(const o of out){const ks=new Set(o.set.map(a=>a.k));if(keep.every(p=>p.set.filter(a=>ks.has(a.k)).length<=want.n*.5))keep.push(o);if(keep.length===3)break}
 if(!keep.length&&free.length>=want.n&&want.n){ // no single floor fits: fill the emptier floor, then the rest on the other
  const c={n1:0,n2:0};free.forEach(a=>c[a.f]++);const big=c.n1>=c.n2?'n1':'n2',sm=big==='n1'?'n2':'n1';
  const A=suggestSeats({...want,n:c[big],where:big},get).options[0],B=suggestSeats({...want,n:want.n-c[big],where:sm},get).options[0];
  if(A&&B)keep.push({f:big,split:true,wide:Math.max(A.wide,B.wide),set:[...A.set,...B.set]})}
 for(const o of keep){o.set.sort((a,b)=>a.f<b.f?-1:a.f>b.f?1:a.no-b.no);o.keys=o.set.map(a=>a.k);o.pairs=o.set.filter(a=>o.keys.includes(a.mate)).length/2;o.rows=new Set(o.set.map(a=>a.run)).size;o.room=Math.min(...o.set.map(a=>roomGap(a,'meet')));o.zones=[...new Set(o.set.map(a=>FLOORS[a.f].short+' '+a.zone))]}
 return{options:keep,free:free.length}}
// Used when Claude is unavailable: read the obvious facts out of the sentence.
function readAsk(t,known=[]){const s=t.toLowerCase(),n=(s.match(/\b(\d{1,3})\s*(?:\w+\s+)?(?:seats?|people|persons?|members?|desks?|engineers?|developers?|interns?|joiners?|folks)/)||s.replace(/(nyati|zone)\s*\d/g,'').match(/\b(\d{1,3})\b/)||[])[1],f=/nyati\s*(?:tech park\s*)?1/.test(s)?'n1':/nyati\s*(?:tech park\s*)?2/.test(s)?'n2':'',z=(s.match(/zone\s*(\d)/)||[])[1];
 const named=[...known].sort((a,b)=>b.length-a.length).find(x=>(' '+s.replace(/[^a-z0-9]+/g,' ')+' ').includes(' '+x.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()+' '));
 const team=named||(t.match(/\bfor (?:the |our )?([A-Z][\w&.]*(?: [A-Z][\w&.]*)*)/)||[])[1]||'';
 return{count:+n||0,team,pattern:/fac(e|ing)|opposite/.test(s)?'facing':/\brow\b|\bline\b/.test(s)?'row':'together',near:/meeting|conference/.test(s)?'meeting':/near (?:their|the|our) (?:team|others|existing)/.test(s)?'team':'any',where:f?f+(z?'|Zone '+z:''):'any'}}
