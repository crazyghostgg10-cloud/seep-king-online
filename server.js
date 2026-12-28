const http=require('http'),fs=require('fs'),crypto=require('crypto'),E=require('./engine');
const rooms={};
const moves=(s,p)=>E.visible(s,p).flatMap(c=>E.legal(s,p,c).map(m=>({c,m})));
function play(r,c,m){const s=r.s,p=s.turn,got=m.type=='collect'?[...m.groups.flat(),...(m.house?m.house.groups.flat():[])]:[];
E.apply(s,c,m);r.log=[{p,c,got,type:m.type,v:m.v,text:m.text},...r.log].slice(0,6);r.botAt=Date.now()+4000}
const total=(r,t)=>r.rounds.reduce((n,x)=>n+x[t],0)+(r.s&&!r.s.done?E.score(r.s,t):0);
function finish(r){const s=r.s;if(s&&s.over&&!s.done){if(s.loser==null){const failed=[0,1].filter(t=>E.seepCount(s,t)>0&&E.cardScore(s,t)<25);if(failed.length===1)s.loser=failed[0]}r.rounds.push([E.score(s,0),E.score(s,1)]);s.done=1}}
const end=r=>r.s.over&&(r.s.loser!=null||(r.mode=='classic'?r.rounds.length>=5:r.mode=='baazi'?Math.abs(total(r,0)-total(r,1))>=100:true));
function view(r,i){finish(r);const s=r.s,o={pub:r.pub,mode:r.mode,n:r.seats.length,match:r.match,code:r.code,me:i,names:r.seats.map((x,n)=>x?x.name:null),offline:r.seats.map(x=>!!(x&&Date.now()-x.seen>10000)),reconnectLeft:r.seats.map(x=>x?Math.max(0,180-Math.floor((Date.now()-Math.max(x.seen+10000,r.s?.disconnectedSince||0))/1000)):0),log:r.log};if(!s)return o;
return{...o,turn:s.turn,call:s.call,over:s.over,loser:s.loser,end:!!s.over&&end(r),rounds:r.rounds,winner:s.loser!=null?1-s.loser:total(r,0)==total(r,1)?-1:total(r,0)>total(r,1)?0:1,left:Math.max(0,Math.ceil((s.deadline-Date.now())/1000)),score:[E.score(s,0),E.score(s,1)],cardPoints:[E.cardScore(s,0),E.cardScore(s,1)],seepCount:[E.seepCount(s,0),E.seepCount(s,1)],seepBonus:[E.seepBonus(s,0),E.seepBonus(s,1)],total:[total(r,0),total(r,1)],
floor:s.call?s.floor:[],houses:s.houses.map(h=>({v:h.v,teams:h.teams,pakka:h.groups.length>1,cards:h.groups.flat()})),counts:s.hands.map(h=>h.length),hand:E.visible(s,i),
calls:i==0&&!s.call?E.calls(s):[],moves:moves(s,i).map(({c,m})=>({c:c.id,type:m.type,text:m.text,v:m.v}))}}
function deal(r){finish(r);if(!r.s||end(r)){r.rounds=[];r.match++}r.s=E.newGame(undefined,undefined,r.seats.length);r.log=[]}
function act(b){let r,i;const name=String(b.name||'').replace(/[<>&"']/g,'').slice(0,12)||'Player',token=crypto.randomUUID();
const MODES=['1v1','2v2','classic','baazi'],mode=MODES.includes(b.mode)?b.mode:'2v2';
const make=pub=>{if(Object.keys(rooms).length>500)throw Error('सर्वर भरा हुआ है');const code=crypto.randomBytes(3).toString('hex').toUpperCase();return rooms[code]={code,mode,pub,used:Date.now(),match:0,rounds:[],seats:Array(mode=='1v1'?2:4).fill(null),s:null,log:[]}};
const sit=(r,k)=>{r.seats[k]={name,token,seen:Date.now()};r.used=Date.now();if(r.pub&&r.seats.every(x=>x))deal(r);return{token,...view(r,k)}};
if(b.a=='create')return sit(make(false),0);
if(b.a=='find'){r=Object.values(rooms).find(x=>x.pub&&x.mode==mode&&!x.s&&x.seats.includes(null))||make(true);return sit(r,r.seats.indexOf(null))}
r=rooms[String(b.code||'').toUpperCase()];if(!r)throw Error('रूम नहीं मिला');r.used=Date.now();
if(b.a=='join'){i=Number(b.seat);if(!Number.isInteger(i)||i<=0||i>=r.seats.length||r.seats[i]||r.s||r.pub)throw Error('यह सीट खाली नहीं है');return sit(r,i)}
i=r.seats.findIndex(x=>x&&x.token===b.token);if(i<0)throw Error('आप इस रूम में नहीं हैं');r.seats[i].seen=Date.now();const s=r.s;
if(b.a=='leave'&&!s){r.seats[i]=null;if(!r.pub&&i==0)delete rooms[r.code];return{}}
if(b.a=='start'&&(r.pub?s&&s.over&&!end(r):i==0&&(!s||s.over))&&r.seats.every(x=>x))deal(r);
if(b.a=='call'&&i==0&&s&&!s.over&&!s.call&&E.calls(s).includes(b.v)){s.call=b.v;s.deadline=Date.now()+E.CFG.TURN*1000}
if(b.a=='move'&&s&&s.turn==i){E.tick(s);const x=moves(s,i)[b.n];if(x&&x.c.id===b.c)play(r,x.c,x.m)}
return view(r,i)}
setInterval(()=>{const now=Date.now();for(const r of Object.values(rooms)){if(!r.s){r.seats=r.seats.map(x=>x&&now-x.seen>180000?null:x);if(r.seats.every(x=>!x)&&now-r.used>180000)delete rooms[r.code]}else{const gone=r.seats.findIndex(x=>x&&now-x.seen>10000);if(!r.s.over&&gone>=0){if(!r.s.disconnectedSince){r.s.disconnectedSince=r.seats[gone].seen+10000;r.s.disconnected=gone}if(now-r.s.disconnectedSince>=180000){r.s.over=true;r.s.loser=gone%2}}else if(gone<0){delete r.s.disconnectedSince;delete r.s.disconnected;E.tick(r.s)}if(now-r.used>36e5)delete rooms[r.code]}}},500);
http.createServer((q,res)=>{if(q.method!='POST'){res.writeHead(200,{'content-type':'text/html;charset=utf-8'});return res.end(fs.readFileSync(__dirname+'/index.html'))}
let d='';q.on('data',x=>{d+=x;if(d.length>2000)q.destroy()});q.on('end',()=>{let out;try{out=act(JSON.parse(d))}catch(e){out={error:e.message}}res.end(JSON.stringify(out))})}).listen(process.env.PORT||3000,'0.0.0.0');
