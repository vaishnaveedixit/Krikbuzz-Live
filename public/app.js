const API = "";
let token = localStorage.getItem("krikbuzz_token") || "";
let user = JSON.parse(localStorage.getItem("krikbuzz_user") || "null");
let selectedBucket = null, lastSeq = 0, socket, authMode = "login", currentMatch = null, currentScore = null;
let feedCycle = null, feedInnings = null, currentBalls = [];
const $ = id => document.getElementById(id);
function escapeHtml(value){
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  })[char]);
}

function headers(){return {"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})};}
async function api(path,options={}){const r=await fetch(API+path,{...options,headers:{...headers(),...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||`Request failed (${r.status})`);return data;}

$("closeModal").onclick=()=> $("modal").classList.add("hidden");
$("modal").addEventListener("click",e=>{
  if(e.target.id==="modal") $("modal").classList.add("hidden");
});

function openAuth(mode){
  authMode=mode;
  $("modalTitle").textContent=mode==="login"?"Welcome back":"Create your fan account";
  $("nameLabel").classList.toggle("hidden",mode==="login");
  $("authError").textContent="";
  $("modal").classList.remove("hidden");
}

function authUI(){
  $("authArea").innerHTML=user
    ? `<span class="muted">${escapeHtml(user.name)}</span> <button class="ghost" id="logout">Log out</button>`
    : `<button class="ghost" id="loginOpen">Log in</button><button class="primary" id="signupOpen">Join free</button>`;

  if(user){
    $("logout").onclick=()=>{
      token="";
      user=null;
      localStorage.removeItem("krikbuzz_token");
      localStorage.removeItem("krikbuzz_user");
      authUI();
    };
  }else{
    $("loginOpen").onclick=()=>openAuth("login");
    $("signupOpen").onclick=()=>openAuth("signup");
  }

  $("authForm").onsubmit=async e=>{
    e.preventDefault();
    try{
      const body={
        email:$("emailInput").value.trim(),
        password:$("passwordInput").value
      };
      if(authMode==="signup") body.name=$("nameInput").value.trim();

      const d=await api(`/api/auth/${authMode}`,{
        method:"POST",
        body:JSON.stringify(body)
      });

      token=d.token;
      user=d.user;
      localStorage.setItem("krikbuzz_token",token);
      localStorage.setItem("krikbuzz_user",JSON.stringify(user));
      $("modal").classList.add("hidden");
      authUI();
      $("predictionMsg").textContent="Choose a bucket and submit your prediction.";
    }catch(e){
      $("authError").textContent=e.message;
    }
  };
}
function renderBall(b){lastSeq=Math.max(lastSeq,Number(b.seq));const item=document.createElement("div");item.className="feed-item";const result=b.isWicket?"W":(Number(b.runs)+Number(b.extras));item.innerHTML=`<span class="ball-number">${b.over}.${b.ball}</span><span class="ball-result ${b.isWicket?"wicket":""}">${result}${b.extraType?" +"+b.extraType:""}</span><span class="ball-detail">${escapeHtml(b.batter)} · ${escapeHtml(b.bowler)}</span>`;$("feed").prepend(item);while($("feed").children.length>12)$("feed").lastChild.remove();$("updated").textContent=new Date().toLocaleTimeString();}

function updatePredictionTarget(){
  const target = $("predictionTarget");
  if(!target || !currentMatch || !currentScore) return;

  const balls = currentBalls || [];
  const lastBall = balls.length ? balls[balls.length - 1] : null;

  const nextOver = lastBall
    ? Number(lastBall.over_number) + 1
    : 0;

  target.textContent =
    `Predict over ${nextOver + 1}. Predictions lock at the first delivery.`;
}

async function refreshScore(){
  try {
    const d = await api("/api/matches/demo");

    currentMatch = d.match;
    currentScore = d.score;
    currentBalls = d.balls || [];
    updatePredictionTarget();

    $("score").childNodes[0].textContent = d.score.runs;
    $("score").querySelector("span").textContent = `/${d.score.wickets}`;
    $("overs").textContent = `${d.score.overs} OVERS`;
     if ($("heroScore")) $("heroScore").textContent = `${d.score.runs}/${d.score.wickets}`;
     if ($("heroOvers")) $("heroOvers").textContent = `${d.score.overs} overs`;
    $("rr").textContent = d.score.runRate.toFixed(2);
    $("legal").textContent = d.score.legalBalls;

    const cycleChanged = feedCycle !== Number(d.match.cycle);
    const inningsChanged = feedInnings !== Number(d.match.innings);

    if (cycleChanged || inningsChanged) {
      feedCycle = Number(d.match.cycle);
      feedInnings = Number(d.match.innings);

      $("feed").innerHTML = "";

      if (d.balls.length) {
        d.balls.forEach(b => renderBall({
          seq: b.seq,
          cycle: b.cycle,
          innings: b.innings,
          over: b.over_number,
          ball: b.ball_number,
          batter: b.batter,
          bowler: b.bowler,
          runs: b.runs,
          extras: b.extras,
          isWicket: b.is_wicket,
          extraType: b.extra_type
        }));
      } else {
        $("feed").innerHTML = '<div class="empty">Waiting for the first delivery…</div>';
      }
    }
  } catch(e) {
    console.error("Score refresh failed:", e);
  }
}
function connect(){const protocol=location.protocol==="https:"?"wss":"ws";socket=new WebSocket(`${protocol}://${location.host}/ws?matchId=demo&since=${lastSeq}`);socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==="ball"){
    if(m.seq>lastSeq){
      lastSeq = Number(m.seq);
      if(Number(m.cycle)===feedCycle && Number(m.innings)===feedInnings){
        renderBall(m);
      }
    }
  }if(m.type==="commentary"){const el=document.createElement("div");el.className="commentary-item";el.textContent=`#${m.seq} · ${m.text}`;$("commentary").prepend(el);while($("commentary").children.length>5)$("commentary").lastChild.remove();}if(m.type==="chat")addChat(m);};socket.onclose=()=>setTimeout(connect,1500);socket.onerror=()=>socket.close();}
document.querySelectorAll("[data-bucket]").forEach(b=>b.onclick=()=>{selectedBucket=b.dataset.bucket;document.querySelectorAll("[data-bucket]").forEach(x=>x.classList.toggle("selected",x===b));});
$("submitPrediction").onclick=async()=>{if(!user){openAuth("login");return;}if(!selectedBucket){$("predictionMsg").textContent="Choose a runs bucket first.";return;}if(!currentMatch||!currentScore){$("predictionMsg").textContent="Match data is still loading. Try again.";return;}try{const innings=Number(currentMatch.innings);const legalBalls=Number(currentScore.legalBalls);const over=Math.floor(legalBalls/6)+(legalBalls%6===0?0:1);await api("/api/matches/demo/predictions",{method:"POST",body:JSON.stringify({innings,over,bucket:selectedBucket})});$("predictionMsg").textContent=`Prediction submitted for innings ${innings}, over ${over+1}!`;loadLeaderboard();}catch(e){$("predictionMsg").textContent=e.message;}};
async function loadLeaderboard(){try{const d=await api("/api/matches/demo/leaderboard");$("leaderboard").innerHTML=d.leaderboard.length?d.leaderboard.map((u,i)=>`<div class="leader-row"><span>${i+1}. ${escapeHtml(u.name)}</span><b>${u.points} pts</b></div>`).join(""):'<div class="empty">No scores yet. Be the first to play.</div>';}catch(e){$("leaderboard").textContent=e.message;}}
function addChat(m){const el=document.createElement("div");el.className="chat-line";el.innerHTML=`<b>${escapeHtml(m.user?.name||"Fan")}</b>${escapeHtml(m.text)}<small>${new Date(m.createdAt||Date.now()).toLocaleTimeString()}</small>`;$("chatMessages").append(el);$("chatMessages").scrollTop=$("chatMessages").scrollHeight;}
$("chatForm").onsubmit=async e=>{e.preventDefault();if(!user){openAuth("login");return;}const text=$("chatText").value.trim();if(!text)return;try{const d=await api("/api/matches/demo/chat",{method:"POST",body:JSON.stringify({text})});$("chatText").value="";if(!socket||socket.readyState!==1)addChat({user,text,createdAt:new Date()});$("chatMsg").textContent="";}catch(e){$("chatMsg").textContent=e.message;}};
$("askForm").onsubmit=async e=>{e.preventDefault();$("answer").textContent="Checking verified match data…";try{const d=await api("/api/matches/demo/ask",{method:"POST",body:JSON.stringify({question:$("question").value})});$("answer").textContent=d.answer;}catch(e){$("answer").textContent=e.message;}};
document.querySelectorAll(".suggestions button").forEach(b=>b.onclick=()=>{$("question").value=b.textContent;$("askForm").requestSubmit();});
async function loadChat(){try{const d=await api("/api/matches/demo/chat");$("chatMessages").innerHTML="";d.messages.forEach(m=>addChat({user:{name:m.name},text:m.text,createdAt:m.createdAt}));}catch{}}
authUI();refreshScore();loadLeaderboard();loadChat();connect();setInterval(refreshScore,5000);

function renderDemoCricket(){
  const data = window.KRIKBUZZ_DEMO;
  if(!data) return;

  const teams = Object.fromEntries(data.teams.map(t => [t.id,t]));
  const teamName = id => teams[id]?.name || id;

  const upcoming = $("upcomingMatches");
  const results = $("matchResults");
  const next = $("nextMatches");
  const players = $("playerDirectory");

  upcoming.innerHTML = data.matches.map(m => `
    <article class="panel demo-card">
      <div class="demo-card-top"><span>${escapeHtml(m.competition)}</span><b>UPCOMING</b></div>
      <h3>${escapeHtml(teamName(m.home))} <span>vs</span> ${escapeHtml(teamName(m.away))}</h3>
      <p>${escapeHtml(m.date)} · ${escapeHtml(m.time)}</p>
      <small>${escapeHtml(m.venue)}</small>
    </article>
  `).join("");

  results.innerHTML = data.results.map(r => {
    const winner = teams[r.winner];
    const loserId = r.winner === r.home ? r.away : r.home;
    return `
      <article class="panel demo-card">
        <div class="demo-card-top"><span>${escapeHtml(r.competition)}</span><b>COMPLETED · DEMO</b></div>
        <h3>${escapeHtml(teamName(r.home))} <span>vs</span> ${escapeHtml(teamName(r.away))}</h3>
        <div class="demo-scores">
          <span>${escapeHtml(r.homeScore)}</span>
          <span>${escapeHtml(r.awayScore)}</span>
        </div>
        <p class="demo-winner">${escapeHtml(winner?.name || r.winner)} won</p>
        <small>${escapeHtml(r.margin)} · Defeated ${escapeHtml(teamName(loserId))}</small>
      </article>
    `;
  }).join("");

  next.innerHTML = data.results.map(r => {
    const fixture = data.nextFixtures.find(f => f.id === r.nextMatch);
    if(!fixture) return "";
    const opponent = fixture.home === r.winner ? fixture.away : fixture.home;
    return `
      <article class="panel demo-card">
        <div class="demo-card-top"><span>DEMO CHAMPIONSHIP</span><b>ILLUSTRATIVE</b></div>
        <h3>${escapeHtml(teamName(r.winner))} <span>vs</span> ${escapeHtml(teamName(opponent))}</h3>
        <p>${escapeHtml(teamName(r.winner))} advances after its demo win.</p>
        <small>${escapeHtml(fixture.date)} · ${escapeHtml(fixture.time)} · ${escapeHtml(fixture.venue)}</small>
        <p class="muted">${escapeHtml(fixture.note)}</p>
      </article>
    `;
  }).join("");

  players.innerHTML = data.teams.map(t => `
    <article class="panel demo-card">
      <div class="demo-card-top"><span>PLAYER DIRECTORY</span><b>${escapeHtml(t.short)}</b></div>
      <h3>${escapeHtml(t.name)}</h3>
      <div class="demo-player-list">
        ${t.players.map((name,i) => `<div><span>${i+1}</span>${escapeHtml(name)}</div>`).join("")}
      </div>
      <small>Illustrative player list · Not a confirmed playing XI</small>
    </article>
  `).join("");
}

renderDemoCricket();
