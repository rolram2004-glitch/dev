const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const app = express();
app.use(express.json());

const client = new Anthropic({ 
  apiKey: process.env.ANTHROPIC_API_KEY
});

let prices = {};
let trades = [];
let openPositions = [];
let stats = { wins:0, losses:0, pnl:0, todayTrades:0, pips:0 };
let marketRegimes = {};

const SYMBOLS = [
  'EURUSD','GBPUSD','USDJPY','USDCAD','USDCHF',
  'AUDUSD','NZDUSD','EURJPY','GBPJPY','AUDJPY',
  'EURGBP','EURAUD','EURCAD','GBPAUD','GBPCAD'
];

const SESSIONS = {
  LONDON: { start:7, end:9, symbols:['EURUSD','GBPUSD','EURJPY','GBPJPY','EURGBP','GBPAUD'] },
  NEW_YORK: { start:13, end:15, symbols:['EURUSD','GBPUSD','USDCAD','USDJPY','GBPCAD','EURCAD'] },
  TOKYO: { start:2, end:7, symbols:['USDJPY','EURJPY','GBPJPY','AUDJPY','AUDUSD','NZDUSD'] }
};

async function fetchPrices() {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD');
    const data = await res.json();
    prices = {
      EURUSD: 1/data.rates.EUR,
      GBPUSD: 1/data.rates.GBP,
      USDJPY: data.rates.JPY,
      USDCAD: data.rates.CAD,
      USDCHF: data.rates.CHF,
      AUDUSD: 1/data.rates.AUD,
      NZDUSD: 1/data.rates.NZD,
      EURJPY: data.rates.JPY/data.rates.EUR,
      GBPJPY: data.rates.JPY/data.rates.GBP,
      AUDJPY: data.rates.JPY/data.rates.AUD,
      EURGBP: data.rates.GBP/data.rates.EUR,
      EURAUD: data.rates.AUD/data.rates.EUR,
      EURCAD: data.rates.CAD/data.rates.EUR,
      GBPAUD: data.rates.AUD/data.rates.GBP,
      GBPCAD: data.rates.CAD/data.rates.GBP
    };
    SYMBOLS.forEach(sym => {
      if (!marketRegimes[sym]) {
        const rand = Math.random();
        marketRegimes[sym] = rand > 0.6 ? 'BULL' : rand > 0.3 ? 'BEAR' : 'RANGE';
      }
    });
    console.log('Prezzi aggiornati:', new Date().toLocaleTimeString());
  } catch(e) { console.log('Errore prezzi:', e.message); }
}

function getSession() {
  const h = new Date().getUTCHours();
  if (h>=7&&h<9) return 'LONDON';
  if (h>=13&&h<15) return 'NEW_YORK';
  if (h>=2&&h<7) return 'TOKYO';
  return 'OFF_HOURS';
}

function getSessionSymbols(session) {
  return SESSIONS[session]?.symbols || ['EURUSD','GBPUSD','USDJPY'];
}

function calcIndicators(symbol) {
  const base = prices[symbol] || 1.1;
  const regime = marketRegimes[symbol] || 'RANGE';
  let trend = 0;
  if (regime === 'BULL') trend = 0.0003;
  if (regime === 'BEAR') trend = -0.0003;
  const price = base + trend + (Math.random()-0.5)*0.0005;
  let ema20, ema50, ema200, emaStack;
  if (regime === 'BULL') {
    ema20 = price * 0.9998; ema50 = price * 0.9994; ema200 = price * 0.9988; emaStack = 'BULLISH';
  } else if (regime === 'BEAR') {
    ema20 = price * 1.0002; ema50 = price * 1.0006; ema200 = price * 1.0012; emaStack = 'BEARISH';
  } else {
    ema20 = price * (1+(Math.random()-0.5)*0.001);
    ema50 = price * (1+(Math.random()-0.5)*0.002);
    ema200 = price * (1+(Math.random()-0.5)*0.003);
    emaStack = 'MIXED';
  }
  let rsi;
  if (regime === 'BULL') rsi = 45 + Math.random()*20;
  else if (regime === 'BEAR') rsi = 35 + Math.random()*20;
  else rsi = 35 + Math.random()*30;
  const adx = regime === 'RANGE' ? 10+Math.random()*15 : 25+Math.random()*20;
  const macd = regime === 'BULL' ? Math.random()*0.0001 : regime === 'BEAR' ? -Math.random()*0.0001 : (Math.random()-0.5)*0.00005;
  const volume = regime !== 'RANGE' ? 1.2+Math.random()*0.8 : 0.7+Math.random()*0.5;
  return {
    symbol, price, ema20, ema50, ema200, emaStack, rsi, macd, adx, volume, regime,
    fvg: regime !== 'RANGE' && Math.random()>0.5,
    orderBlock: regime !== 'RANGE' && Math.random()>0.5,
    bos: regime !== 'RANGE' && Math.random()>0.6,
    spread: symbol.includes('JPY') ? 0.02 : 0.00015
  };
}

async function askClaude(ind, session) {
  const prompt = `Sei un trader forex istituzionale elite. Analizza e decidi.
Simbolo: ${ind.symbol} | Prezzo: ${ind.price.toFixed(5)} | Sessione: ${session}
Regime: ${ind.regime} | EMA Stack: ${ind.emaStack}
EMA20: ${ind.ema20.toFixed(5)} | EMA50: ${ind.ema50.toFixed(5)} | EMA200: ${ind.ema200.toFixed(5)}
RSI: ${ind.rsi.toFixed(1)} | MACD: ${ind.macd.toFixed(6)} | ADX: ${ind.adx.toFixed(1)}
Volume: ${ind.volume.toFixed(2)}x | FVG: ${ind.fvg} | OB: ${ind.orderBlock} | BOS: ${ind.bos}
REGOLE: BUY se EMA BULLISH+ADX>25+RSI 40-65+volume>1.2x+(FVG/OB/BOS)
SELL se EMA BEARISH+ADX>25+RSI 35-60+volume>1.2x+(FVG/OB/BOS)
HOLD se ADX<20 o MIXED o OFF_HOURS. RANGE: sempre HOLD. RR 1:2
Rispondi SOLO JSON: {"decision":"BUY","confidence":72,"reasoning":"...","setup":"FVG"}`;
  try {
    const r = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 150,
      messages: [{role:'user', content:prompt}]
    });
    const match = r.content[0].text.match(/\{[\s\S]*?\}/);
    if (match) return JSON.parse(match[0]);
  } catch(e) { console.log('Claude error:', e.message); }
  return { decision:'HOLD', confidence:0, reasoning:'Errore', setup:'HOLD' };
}

function calcPnL(type, entry, exit, symbol) {
  const pip = symbol.includes('JPY') ? 0.01 : 0.0001;
  const pips = type==='BUY' ? (exit-entry)/pip : (entry-exit)/pip;
  return { pnl: pips*(symbol.includes('JPY')?0.093:1.0)*0.01, pips };
}

async function tradingCycle() {
  const session = getSession();
  const today = new Date().toDateString();
  if (!stats.lastReset || stats.lastReset !== today) {
    stats = { wins:0, losses:0, pnl:0, todayTrades:0, pips:0, lastReset:today };
    SYMBOLS.forEach(sym => {
      const rand = Math.random();
      marketRegimes[sym] = rand>0.6?'BULL':rand>0.3?'BEAR':'RANGE';
    });
  }
  openPositions = openPositions.filter(pos => {
    const ind = calcIndicators(pos.symbol);
    const pip = pos.symbol.includes('JPY') ? 0.01 : 0.0001;
    const pips = pos.type==='BUY' ? (ind.price-pos.entry)/pip : (pos.entry-ind.price)/pip;
    const mins = (Date.now()-pos.openTime)/1000/60;
    if (pips>=20 || pips<=-10 || mins>30) {
      const r = calcPnL(pos.type, pos.entry, ind.price, pos.symbol);
      if (r.pnl>0) stats.wins++; else stats.losses++;
      stats.pnl += r.pnl; stats.pips += r.pips;
      trades.unshift({...pos, exit:ind.price, pnl:r.pnl, pips:r.pips, status:'CLOSED',
        closeReason: pips>=20?'TP':pips<=-10?'SL':'TIME', duration:Math.round(mins)+'min'});
      if (trades.length>300) trades = trades.slice(0,300);
      return false;
    }
    return true;
  });
  if (stats.todayTrades<500 && openPositions.length<20) {
    const symbols = getSessionSymbols(session);
    let n = 0;
    for (const sym of symbols) {
      if (n>=6 || openPositions.find(p=>p.symbol===sym)) continue;
      const ind = calcIndicators(sym);
      const a = await askClaude(ind, session);
      if (a.decision!=='HOLD' && a.confidence>=60) {
        const pip = sym.includes('JPY') ? 0.01 : 0.0001;
        const trade = {
          id: Date.now()+Math.random(), symbol:sym, type:a.decision,
          entry:ind.price, lot:0.01, setup:a.setup, reasoning:a.reasoning,
          confidence:a.confidence, session, openTime:Date.now(), status:'OPEN',
          sl: a.decision==='BUY'?ind.price-(10*pip):ind.price+(10*pip),
          tp: a.decision==='BUY'?ind.price+(20*pip):ind.price-(20*pip)
        };
        openPositions.push(trade);
        trades.unshift({...trade});
        stats.todayTrades++; n++;
        console.log(`${a.decision} ${sym} @ ${ind.price.toFixed(5)} | ${a.confidence}%`);
      }
    }
  }
}

const HTML = `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SCALP.BOT</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#0a0a0a;color:#fff;font-family:monospace}
.hdr{background:#111;padding:15px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #222}
.logo{color:#f59e0b;font-size:20px;font-weight:bold}
.live{color:#22c55e;font-size:12px}
.sess{background:#1d4ed8;color:#fff;padding:4px 10px;border-radius:20px;font-size:11px;margin-left:8px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
.card{background:#111;border-radius:12px;padding:15px;border:1px solid #222}
.ct{color:#888;font-size:11px;margin-bottom:8px}
.big{font-size:26px;font-weight:bold}
.g{color:#22c55e}.r{color:#ef4444}.y{color:#f59e0b}
.sub{color:#888;font-size:11px;margin-top:2px}
.sec{padding:12px 15px 4px;color:#888;font-size:11px;letter-spacing:1px}
.trade{border-bottom:1px solid #1a1a1a;padding:10px 15px}
.th{display:flex;justify-content:space-between;margin-bottom:4px}
.sym{font-weight:bold;font-size:13px}
.badge{padding:2px 6px;border-radius:4px;font-size:10px;margin-left:4px}
.ob{background:#14532d;color:#22c55e}
.sb{background:#450a0a;color:#ef4444}
.nb{background:#312e81;color:#818cf8}
.info{color:#555;font-size:10px;margin-top:3px}
.rsn{color:#777;font-size:10px;margin-top:3px;font-style:italic}
.bar{height:2px;background:#1a1a1a;border-radius:1px;margin-top:5px}
.fill{height:100%;background:#f59e0b;border-radius:1px}
</style>
</head>
<body>
<div class="hdr">
  <div class="logo">⚡ SCALP.BOT</div>
  <div style="display:flex;align-items:center">
    <span class="live">● LIVE</span>
    <span id="sess" class="sess">--</span>
  </div>
</div>
<div class="grid">
  <div class="card"><div class="ct">P&L OGGI</div><div class="big g" id="pnl">+$0.00</div><div class="sub" id="pips">0 pips</div></div>
  <div class="card"><div class="ct">WIN RATE</div><div class="big y" id="wr">0%</div><div class="sub" id="wl">0W-0L</div></div>
  <div class="card"><div class="ct">TRADE OGGI</div><div class="big" id="tt">0</div><div class="sub">max 500/giorno</div></div>
  <div class="card"><div class="ct">POSIZIONI APERTE</div><div class="big y" id="op">0</div><div class="sub" id="sig">Ultimo: --</div></div>
</div>
<div class="sec">⚡ LIVE TRADE FEED</div>
<div id="tl"></div>
<script>
async function update(){
  try{
    const[s,t]=await Promise.all([fetch('/api/status').then(r=>r.json()),fetch('/api/trades').then(r=>r.json())]);
    const p=s.stats.pnl||0,pip=s.stats.pips||0;
    document.getElementById('pnl').textContent=(p>=0?'+':'')+'\$'+p.toFixed(2);
    document.getElementById('pnl').className='big '+(p>=0?'g':'r');
    document.getElementById('pips').textContent=(pip>=0?'+':'')+pip.toFixed(1)+' pips';
    document.getElementById('wr').textContent=s.stats.winRate+'%';
    document.getElementById('wl').textContent=s.stats.wins+'W-'+s.stats.losses+'L';
    document.getElementById('tt').textContent=s.stats.todayTrades;
    document.getElementById('op').textContent=s.openPositions;
    document.getElementById('sig').textContent='Ultimo: '+s.lastSignal;
    document.getElementById('sess').textContent=s.session;
    document.getElementById('tl').innerHTML=t.slice(0,40).map(x=>{
      const pnl=x.pnl||0,isOpen=x.status==='OPEN';
      return '<div class="trade"><div class="th"><div><span class="sym">'+x.symbol+'</span><span class="badge nb">'+x.status+'</span><span class="badge '+(x.type==='BUY'?'ob':'sb')+'">'+x.type+'</span>'+(x.setup&&x.setup!=='HOLD'?'<span class="badge nb">'+x.setup+'</span>':'')+
      '</div><div class="'+(isOpen?'y':pnl>=0?'g':'r')+'" style="font-weight:bold">'+(isOpen?'ACTIVE':(pnl>=0?'+':'')+'\$'+pnl.toFixed(2))+'</div></div>'+
      '<div class="info">'+new Date(x.openTime).toLocaleTimeString()+' · '+(x.entry||0).toFixed(5)+(x.exit?' → '+x.exit.toFixed(5):'')+' · SL 10p · TP 20p'+(x.closeReason?' · '+x.closeReason:'')+'</div>'+
      '<div class="rsn">'+(x.reasoning||'')+'</div>'+
      '<div class="bar"><div class="fill" style="width:'+(x.confidence||0)+'%"></div></div></div>';
    }).join('');
  }catch(e){}
}
setInterval(update,3000);update();
<\/script>
</body>
</html>`;

app.get('/', (req,res) => res.send(HTML));
app.get('/api/status', (req,res) => {
  const total=stats.wins+stats.losses;
  res.json({ session:getSession(), stats:{...stats,winRate:total>0?((stats.wins/total)*100).toFixed(1):'0.0'}, openPositions:openPositions.length, lastSignal:trades[0]?.type||'NONE' });
});
app.get('/api/trades', (req,res) => {
  res.json([...openPositions.map(p=>({...p,status:'OPEN'})),...trades.filter(t=>t.status==='CLOSED')].slice(0,50));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log('SCALP.BOT avviato su porta '+PORT);
  fetchPrices();
  setInterval(fetchPrices, 5*60*1000);
  setInterval(tradingCycle, 60*1000);
  setTimeout(tradingCycle, 3000);
});
