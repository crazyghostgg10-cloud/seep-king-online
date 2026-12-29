const CFG={TURN:60,SEEP:50,CALL_SEEP:25};
const S='♠♥♦♣', R=[0,'A',2,3,4,5,6,7,8,9,10,'J','Q','K'];
const deck=()=>[0,1,2,3].flatMap(s=>Array.from({length:13},(_,i)=>({id:S[s]+R[i+1],s,r:i+1})));
const pts=c=>c.s==0?c.r:(c.s==2&&c.r==10)?6:c.r==1?1:0;
const sum=a=>a.reduce((t,c)=>t+c.r,0), team=p=>p%2;
const visible=(s,p)=>p==s.hands.length-1||s.played[p]?s.hands[p]:s.hands[p].slice(0,4);
function subsets(a,v){const o=[];for(let m=1;m<1<<a.length;m++){const g=a.filter((_,i)=>m>>i&1);if(sum(g)==v)o.push(g)}return o}
// disjoint groups of value v worth the most (points, then card count)
function best(a,v){const all=subsets(a,v);let top=[],ts=0;(function go(i,used,pick,sc){if(sc>ts){ts=sc;top=pick}
for(let j=i;j<all.length;j++)if(!all[j].some(c=>used.has(c)))go(j+1,new Set([...used,...all[j]]),[...pick,all[j]],sc+all[j].reduce((t,c)=>t+100*pts(c)+1,0))})(0,new Set(),[],0);return top}
function newGame(rand=Math.random,now=Date.now(),n=4){let d;do{d=deck();for(let i=51;i;i--){const j=rand()*(i+1)|0;[d[i],d[j]]=[d[j],d[i]]}}while(!d.slice(0,4).some(c=>c.r>8));
return{stock:n==2?d.slice(28):[],hands:n==2?[[...d.slice(0,4),...d.slice(8,16)],[...d.slice(4,8),...d.slice(20,28)]]:[0,1,2,3].map(p=>[...d.slice(p*4,p*4+4),...d.slice(20+p*8,28+p*8)]),floor:d.slice(16,20),houses:[],cap:[[],[]],turn:0,call:null,moves:0,played:[0,0,0,0],seeps:[],callSeep:null,last:0,over:false,loser:null,deadline:now+CFG.TURN*1000}}
const calls=s=>[9,10,11,12,13].filter(v=>visible(s,0).some(c=>c.r==v));
function raw(s,p,c){const rest=visible(s,p).filter(x=>x!==c),out=[];
const safe=gone=>s.houses.every(h=>h===gone||!h.holders.includes(p)||rest.some(x=>x.r==h.v));
const txt=(g,v)=>g.map(x=>x.r).join(' + ')+' = '+v;
const h=s.houses.find(h=>h.v==c.r),gs=best(s.floor,c.r);
if((h||gs.length)&&safe(h))out.push({type:'collect',v:c.r,groups:gs,house:h,text:[h&&'House '+c.r,...gs.map(g=>txt(g,c.r))].filter(Boolean).join(', ')});
for(let v=Math.max(9,c.r);v<=13;v++){const h=s.houses.find(h=>h.v==v);if(!h&&s.houses.length>1)continue;
if(!rest.some(x=>x.r==v)&&!(h&&h.teams.includes(team(p))))continue;if(!safe())continue;
const seen=new Set();for(const base of v==c.r?[[]]:subsets(s.floor,v-c.r)){const extra=best(s.floor.filter(x=>!base.includes(x)),v);
if(v==c.r&&!h&&!extra.length)continue;const groups=[[c,...base],...extra],key=groups.flat().map(x=>x.id).sort().join();
if(!seen.has(key)){seen.add(key);out.push({type:'combine',v,groups,text:groups.map(g=>txt(g,v)).join(', ')})}}}
for(const o of s.houses){if(o.groups.length>1||o.holders.includes(p)||!safe(o))continue;
for(let v=o.v+c.r;v<=13;v++){const h=s.houses.find(h=>h.v==v);if(!rest.some(x=>x.r==v)&&!(h&&h.teams.includes(team(p))))continue;
for(const base of v==o.v+c.r?[[]]:subsets(s.floor,v-o.v-c.r)){const extra=best(s.floor.filter(x=>!base.includes(x)),v),made=[c,...o.groups[0],...base];
out.push({type:'combine',v,from:o,groups:[made,...extra],text:'raise '+o.v+' + '+[c,...base].map(x=>x.r).join(' + ')+' = '+v})}}}
if(!h&&!gs.length&&safe())out.push({type:'throw',text:'Throw '+c.id});return out}
function legal(s,p,c){if(s.over||p!=s.turn||!visible(s,p).includes(c))return[];const m=raw(s,p,c);if(s.moves)return m;if(!s.call)return[];
const fits=x=>x.type!='throw'&&x.v==s.call;if(visible(s,p).some(k=>raw(s,p,k).some(fits)))return m.filter(fits);return c.r==s.call?m.filter(x=>x.type=='throw'):[]}
function addSeep(s,t){const foe=s.seeps.lastIndexOf(1-t);if(foe>=0)s.seeps.splice(foe,1);else if(s.seeps.filter(x=>x==t).length>1)s.seeps=s.seeps.filter(x=>x!=t);else s.seeps.push(t)}
function apply(s,c,m,now=Date.now()){const p=s.turn,t=team(p);if(!legal(s,p,c).some(x=>x.type==m.type&&x.text==m.text))throw Error('illegal move');
const rest=visible(s,p).filter(x=>x!==c);s.hands[p]=s.hands[p].filter(x=>x!==c);
const used=new Set((m.groups||[]).flat());s.floor=s.floor.filter(x=>!used.has(x));
if(m.type=='throw')s.floor.push(c);
else if(m.type=='combine'){if(m.from)s.houses=s.houses.filter(h=>h!==m.from);let h=s.houses.find(h=>h.v==m.v);if(!h)s.houses.push(h={v:m.v,groups:[],teams:[],holders:[]});h.groups.push(...m.groups);if(!h.teams.includes(t))h.teams.push(t);if(rest.some(x=>x.r==m.v)&&!h.holders.includes(p))h.holders.push(p)}
else{used.add(c);if(m.house){m.house.groups.flat().forEach(x=>used.add(x));s.houses=s.houses.filter(h=>h!==m.house)}s.cap[t].push(...used);s.last=t;
if(!s.floor.length&&!s.houses.length&&s.moves<48-s.hands.length){if(!s.moves)s.callSeep=t;else addSeep(s,t)}}
s.played[p]++;s.moves++;s.turn=(p+1)%s.hands.length;s.deadline=now+CFG.TURN*1000;
if(s.hands.every(h=>!h.length)&&s.stock&&s.stock.length)s.hands=s.hands.map(()=>s.stock.splice(0,12));if(s.hands.every(h=>!h.length)){s.over=true;s.cap[s.last].push(...s.floor,...s.houses.flatMap(h=>h.groups.flat()));s.floor=[];s.houses=[]}}
function tick(s,now=Date.now()){if(!s.over&&now>=s.deadline){s.over=true;s.loser=team(s.turn);s.reason='timeout'}}
const cardScore=(s,t)=>s.cap[t].reduce((n,c)=>n+pts(c),0);
const seepCount=(s,t)=>s.seeps.filter(x=>x==t).length;
const seepBonus=(s,t)=>cardScore(s,t)>=25?CFG.SEEP*seepCount(s,t):0;
const score=(s,t)=>cardScore(s,t)+seepBonus(s,t)+(s.callSeep===t?CFG.CALL_SEEP||0:0);
if(typeof module!='undefined')module.exports={CFG,deck,pts,best,newGame,calls,visible,legal,apply,tick,score,cardScore,seepCount,seepBonus,addSeep};
