const http=require('http'),fs=require('fs'),crypto=require('crypto'),E=require('./engine');
const rooms={},BOT=['बॉट 1','बॉट 2','बॉट 3','बॉट 4'];
const moves=(s,p)=>E.visible(s,p).flatMap(c=>E.legal(s,p,c).map(m=>({c,m})));
function play(r,c,m){const s=r.s,p=s.turn,got=m.type=='collect'?[...m.groups.flat(),...(m.house?m.house.groups.flat():[])]:[];
E.apply(s,c,m);r.log=[{p,c,got,type:m.type,text:m.text},...r.log].slice(0,6);r.botAt=Date.now()+4000}
const total=(r,t)=>r.base[t]+(r.s?E.score(r.s,t):0);
const won=r=>r.s.over&&(r.s.loser!=null||Math.abs(total(r,0)-total(r,1))>=100);
function view(r,i){const s=r.s,o={code:r.code,me:i,names:r.seats.map((x,n)=>x?x.name:s?BOT[n]:null),log:r.log};if(!s)return o;
return{...o,turn:s.turn,call:s.call,over:s.over,loser:s.loser,won:won(r),left:Math.max(0,Math.ceil((s.deadline-Date.now())/1000)),score:[E.score(s,0),E.score(s,1)],total:[total(r,0),total(r,1)],
floor:s.call?s.floor:[],houses:s.houses.map(h=>({v:h.v,teams:h.teams,pakka:h.groups.length>1,cards:h.groups.flat()})),counts:s.hands.map(h=>h.length),hand:E.visible(s,i),
calls:i==0&&!s.call?E.calls(s):[],moves:moves(s,i).map(({c,m})=>({c:c.id,type:m.type,text:m.text,v:m.v}))}}
function act(b){let r,i;const name=String(b.name||'').replace(/[<>&"']/g,'').slice(0,12)||'Player',token=crypto.randomUUID();
if(b.a=='create'){const code=crypto.randomBytes(3).toString('hex').toUpperCase();r=rooms[code]={code,seats:[{name,token},null,null,null],s:null,log:[],base:[0,0]};return{token,...view(r,0)}}
r=rooms[String(b.code||'').toUpperCase()];if(!r)throw Error('रूम नहीं मिला');r.used=Date.now();
if(b.a=='join'){i=+b.seat;if(![1,2,3].includes(i)||r.seats[i]||r.s)throw Error('यह सीट खाली नहीं है या खेल शुरू हो चुका है');r.seats[i]={name,token};return{token,...view(r,i)}}
i=r.seats.findIndex(x=>x&&x.token===b.token);if(i<0)throw Error('आप इस रूम में नहीं हैं');const s=r.s;
if(b.a=='start'&&i==0&&(!s||s.over)){r.base=s&&!won(r)?[total(r,0),total(r,1)]:[0,0];r.s=E.newGame();r.log=[]}
if(b.a=='call'&&i==0&&s&&!s.over&&!s.call&&E.calls(s).includes(b.v)){s.call=b.v;s.deadline=Date.now()+E.CFG.TURN*1000}
if(b.a=='move'&&s&&s.turn==i){E.tick(s);const x=moves(s,i)[b.n];if(x&&x.c.id===b.c)play(r,x.c,x.m)}
return view(r,i)}
setInterval(()=>{for(const r of Object.values(rooms)){const s=r.s;if(r.used&&Date.now()-r.used>36e5){delete rooms[r.code];continue}if(!s||s.over)continue;E.tick(s);
if(s.over||r.seats[s.turn]||Date.now()<(r.botAt||0))continue;if(!s.call){s.call=E.calls(s)[0];r.botAt=Date.now()+4000;continue}
const val=({c,m})=>m.type=='collect'?100+E.pts(c)+m.groups.flat().reduce((n,x)=>n+E.pts(x),0):m.type=='combine'?50:-10*E.pts(c)-c.r;
const x=moves(s,s.turn).sort((a,b)=>val(b)-val(a))[0];play(r,x.c,x.m)}},500);
http.createServer((q,res)=>{if(q.method!='POST'){res.writeHead(200,{'content-type':'text/html;charset=utf-8'});return res.end(fs.readFileSync(__dirname+'/index.html'))}
let d='';q.on('data',x=>{d+=x;if(d.length>2000)q.destroy()});q.on('end',()=>{let out;try{out=act(JSON.parse(d))}catch(e){out={error:e.message}}res.end(JSON.stringify(out))})}).listen(process.env.PORT||3000,'0.0.0.0');
