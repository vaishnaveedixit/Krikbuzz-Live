require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const http = require("http");
const jwt = require("jsonwebtoken");
const { WebSocketServer } = require("ws");
const rateLimit = require("express-rate-limit");
const path = require("path");
const { query, pool } = require("./db");
const { signToken, auth, admin } = require("./auth");
const { scoreboard } = require("./cricket");
const { askMatch, moderate } = require("./ai");
const { startSimulator, simulateOne, broadcast } = require("./simulator");

if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required");
const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") || true }));
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "../public")));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));

app.get("/api/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    return res.status(200).json({
      status: "ok",
      backend: "healthy",
      database: "connected",
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error("Health check database failure:", error.message);
    return res.status(503).json({
      status: "error",
      backend: "healthy",
      database: "disconnected"
    });
  }
});

app.post("/api/auth/signup", async (req,res,next)=>{
  try {
    const { email, password, name } = req.body || {};
    if (!email || !password || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || name.length > 80)
      return res.status(400).json({error:"Valid name, email and password (8+ characters) are required"});
    const hash = await bcrypt.hash(password, 12);
    const result = await query("INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'FAN') RETURNING id,name,email,role",
      [name.trim(), email.toLowerCase().trim(), hash]);
    const user = result.rows[0];
    res.status(201).json({token:signToken(user),user});
  } catch(e) { if(e.code==="23505") return res.status(409).json({error:"Email already registered"}); next(e); }
});
app.post("/api/auth/login", async (req,res,next)=>{
  try {
    const {email,password}=req.body||{};
    const result=await query("SELECT * FROM users WHERE email=$1",[String(email||"").toLowerCase()]);
    if(!result.rowCount || !await bcrypt.compare(password||"",result.rows[0].password_hash)) return res.status(401).json({error:"Invalid email or password"});
    const u=result.rows[0], user={id:u.id,name:u.name,email:u.email,role:u.role};
    res.json({token:signToken(user),user});
  } catch(e){next(e);}
});

app.get("/api/matches", async (_req,res,next)=>{
  try {
    const result=await query("SELECT id,title,team_a AS \"teamA\",team_b AS \"teamB\",status,innings,cycle FROM matches ORDER BY created_at DESC");
    res.json({matches:result.rows});
  }catch(e){next(e);}
});

app.get("/api/matches/:id", async (req,res,next)=>{
  try {
    const m=await query("SELECT * FROM matches WHERE id=$1",[req.params.id]);
    if(!m.rowCount)return res.status(404).json({error:"Match not found"});

    const match=m.rows[0];
    const b=await query(
      "SELECT * FROM balls WHERE match_id=$1 AND cycle=$2 AND innings=$3 ORDER BY seq",
      [req.params.id,match.cycle,match.innings]
    );

    res.json({
      match:{
        id:match.id,
        title:match.title,
        teamA:match.team_a,
        teamB:match.team_b,
        status:match.status,
        innings:Number(match.innings),
        cycle:Number(match.cycle)
      },
      score:scoreboard(b.rows),
      balls:b.rows.slice(-12)
    });
  }catch(e){next(e);}
});

app.get("/api/matches/:id/balls", async (req,res,next)=>{
  try {
    const since=Math.max(0,Number(req.query.since||0));
    if(!Number.isSafeInteger(since))return res.status(400).json({error:"since must be an integer"});

    const r=await query(
      "SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 1000",
      [req.params.id,since]
    );

    res.json({
      balls:r.rows.map(b=>({
        type:"ball",
        seq:Number(b.seq),
        cycle:Number(b.cycle),
        innings:Number(b.innings),
        over:Number(b.over_number),
        ball:Number(b.ball_number),
        batter:b.batter,
        bowler:b.bowler,
        runs:Number(b.runs),
        extras:Number(b.extras),
        extraType:b.extra_type,
        isLegal:b.is_legal,
        isWicket:b.is_wicket
      }))
    });
  }catch(e){next(e);}
});
app.post("/api/matches/:id/predictions",auth,async(req,res,next)=>{
  const {innings,over,bucket}=req.body||{};

  if(!Number.isInteger(innings)||!Number.isInteger(over)||over<0||!["0-5","6-10","11+"].includes(bucket))
    return res.status(400).json({error:"Invalid prediction"});

  const c=await pool.connect();

  try{
    await c.query("BEGIN");

    const m=await c.query(
      "SELECT innings,cycle FROM matches WHERE id=$1 FOR UPDATE",
      [req.params.id]
    );

    if(!m.rowCount){
      await c.query("ROLLBACK");
      return res.status(404).json({error:"Match not found"});
    }

    const currentInnings=Number(m.rows[0].innings);
    const currentCycle=Number(m.rows[0].cycle);

    const progress=await c.query(
      "SELECT COALESCE(MAX(over_number),-1)::int AS last_over FROM balls WHERE match_id=$1 AND cycle=$2 AND innings=$3",
      [req.params.id,currentCycle,currentInnings]
    );

    const expectedOver=Number(progress.rows[0].last_over)+1;

    if(innings!==currentInnings||over!==expectedOver){
      await c.query("ROLLBACK");
      return res.status(409).json({
        error:`Only the next eligible over can be predicted (over ${expectedOver})`
      });
    }

    const started=await c.query(
      "SELECT 1 FROM balls WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_number=$4 LIMIT 1",
      [req.params.id,currentCycle,innings,over]
    );

    if(currentInnings!==innings||started.rowCount){
      await c.query("ROLLBACK");
      return res.status(409).json({error:"Prediction is locked because the over has started"});
    }

    const r=await c.query(
      "INSERT INTO predictions(user_id,match_id,cycle,innings,over_number,bucket) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
      [req.user.id,req.params.id,currentCycle,innings,over,bucket]
    );

    await c.query("COMMIT");
    res.status(201).json({prediction:r.rows[0]});

  }catch(e){
    await c.query("ROLLBACK");

    if(e.code==="23505")
      return res.status(409).json({error:"You already predicted for this over"});

    next(e);
  }finally{
    c.release();
  }
});

app.get("/api/matches/:id/leaderboard",async(req,res,next)=>{
  try{
    const match=await query(
      "SELECT cycle FROM matches WHERE id=$1",
      [req.params.id]
    );

    if(!match.rowCount)
      return res.status(404).json({error:"Match not found"});

    const cycle=Number(match.rows[0].cycle);

    const r=await query(`
      SELECT
        u.id,
        u.name,
        COALESCE(SUM(p.points),0)::int AS points,
        COUNT(p.id)::int AS predictions
      FROM users u
      LEFT JOIN predictions p
        ON p.user_id=u.id
        AND p.match_id=$1
        AND p.cycle=$2
      GROUP BY u.id,u.name
      ORDER BY points DESC,u.name ASC
      LIMIT 100
    `,[req.params.id,cycle]);

    res.json({cycle,leaderboard:r.rows});
  }catch(e){next(e);}
});
app.post("/api/matches/:id/chat",auth,async(req,res,next)=>{
  try{
    const text=String(req.body?.text||"").trim();
    if(!text||text.length>500)return res.status(400).json({error:"Message must contain 1-500 characters"});
    const count=await query("SELECT COUNT(*)::int AS n FROM chat_messages WHERE user_id=$1 AND created_at>NOW()-INTERVAL '10 seconds'",[req.user.id]);
    if(count.rows[0].n>=5)return res.status(429).json({error:"Maximum 5 messages per 10 seconds"});
    if(!await moderate(text))return res.status(422).json({error:"Message blocked by moderation"});
    const r=await query("INSERT INTO chat_messages(user_id,match_id,text) VALUES($1,$2,$3) RETURNING id,text,created_at",[req.user.id,req.params.id,text]);
    const message={type:"chat",id:r.rows[0].id,user:{id:req.user.id,name:req.user.name},text,createdAt:r.rows[0].created_at};
    await broadcast(server,req.params.id,message);res.status(201).json({message});
  }catch(e){next(e);}
});
app.get("/api/matches/:id/chat",async(req,res,next)=>{
  try{const r=await query("SELECT c.id,c.text,c.created_at AS \"createdAt\",u.id AS \"userId\",u.name FROM chat_messages c JOIN users u ON u.id=c.user_id WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50",[req.params.id]);res.json({messages:r.rows.reverse()});}catch(e){next(e);}
});
app.post("/api/matches/:id/ask",async(req,res,next)=>{
  try{const question=String(req.body?.question||"").trim();if(!question||question.length>500)return res.status(400).json({error:"Question must contain 1-500 characters"});res.json({answer:await askMatch(req.params.id,question)});}catch(e){next(e);}
});
app.post("/api/matches/:id/simulate",auth,admin,async(req,res,next)=>{
  try{await simulateOne(server,req.params.id);res.json({status:"simulation_step_triggered"});}catch(e){next(e);}
});

// Native WebSocket contract at /ws.
// Register the client before replay, buffer live events, then replay
// through a database watermark to avoid missing deliveries during reconnect.
const server=http.createServer(app);
const wss=new WebSocketServer({noServer:true});

server.on("upgrade",async(request,socket,head)=>{
  const url=new URL(request.url,"http://localhost");

  if(url.pathname!=="/ws"){
    socket.destroy();
    return;
  }

  const matchId=url.searchParams.get("matchId")||"demo";
  const since=Number(url.searchParams.get("since")||0);

  if(!Number.isSafeInteger(since)||since<0){
    socket.destroy();
    return;
  }

  try{
    wss.handleUpgrade(request,socket,head,async ws=>{
      ws.matchId=matchId;
      ws.readyForLive=false;
      ws.pendingLive=[];

      wss.emit("connection",ws,request);

      try{
        const watermarkResult=await query(
          "SELECT COALESCE(MAX(seq),0)::bigint AS watermark FROM balls WHERE match_id=$1",
          [matchId]
        );

        const watermark=Number(watermarkResult.rows[0].watermark);

        const replay=await query(
          "SELECT * FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq",
          [matchId,since,watermark]
        );

        for(const b of replay.rows){
          if(ws.readyState!==1) return;

          ws.send(JSON.stringify({
            type:"ball",
            seq:Number(b.seq),
            cycle:Number(b.cycle),
            innings:Number(b.innings),
            over:Number(b.over_number),
            ball:Number(b.ball_number),
            batter:b.batter,
            bowler:b.bowler,
            runs:Number(b.runs),
            extras:Number(b.extras),
            extraType:b.extra_type,
            isLegal:b.is_legal,
            isWicket:b.is_wicket
          }));
        }

        ws.pendingLive.sort((a,b)=>a.seq-b.seq);

        for(const message of ws.pendingLive){
          if(message.seq>watermark && ws.readyState===1){
            ws.send(JSON.stringify(message));
          }
        }

        ws.pendingLive=[];
        ws.readyForLive=true;

      }catch(error){
        console.error("WebSocket replay error:",error.message);
        ws.close(1011,"Replay failed");
      }
    });
  }catch{
    socket.destroy();
  }
});

wss.on("connection",ws=>{
  ws.readyForLive=false;
  ws.pendingLive=[];
});

const originalClients=wss.clients;

Object.defineProperty(server,"clients",{
  get:()=>({
    *[Symbol.iterator](){
      for(const ws of originalClients){
        if(ws.readyState!==1) continue;

        yield {
          readyState:ws.readyState,
          matchId:ws.matchId,
          send(payload){
            const message=JSON.parse(payload);

            if(message.type==="ball" && !ws.readyForLive){
              ws.pendingLive.push(message);
              return;
            }

            ws.send(payload);
          }
        };
      }
    }
  })
});

server.listen(process.env.PORT||4000,()=>{
  console.log(`Krikbuzz Live API listening on ${process.env.PORT||4000}`);
  startSimulator(server);
});
app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({error:"Internal server error"});});
process.on("SIGTERM",async()=>{server.close();await pool.end();process.exit(0);});
