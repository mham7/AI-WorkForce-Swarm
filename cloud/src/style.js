// The page's look: warm mission control. One orange accent, cream buttons, hardware-like agents.
// System fonts and CSS only: the page loads and runs nothing.
export const CSS = `:root{color-scheme:dark;--ground:#141311;--panel:#1b1917;--raised:#24211e;--line:rgba(255,243,229,.14);--ink:#fcf7f1;--dim:#aaa198;--cream:#fff8ee;--accent:#ff7035;--bad:#ff5a5f;--good:#a9d48f;--mono:"Cascadia Mono",Consolas,ui-monospace,monospace;--sans:"Inter Variable",Inter,"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:5rem}
body{margin:0;background:var(--ground) radial-gradient(1100px 520px at 70% -60px,#4a2313 0,#261710 45%,transparent 75%) no-repeat;color:var(--ink);font:15px/1.55 var(--sans)}
a{color:var(--accent);overflow-wrap:anywhere}:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
body>aside{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:1.4rem;padding:.7rem max(1.2rem,calc(50% - 38rem));background:rgba(20,19,17,.86);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:.55rem;font-size:1.15rem;font-weight:700;letter-spacing:-.04em;white-space:nowrap}.logo{width:1.9rem;height:1.9rem;flex:none}
nav{display:flex;gap:.2rem;overflow-x:auto;scrollbar-width:none;flex:1;min-width:0}nav a{color:var(--ink);text-decoration:none;padding:.4rem .7rem;border-radius:99px;font-size:.9rem;white-space:nowrap}nav a:hover{background:var(--raised)}
.state{order:3;margin:0;font:12px var(--mono);white-space:nowrap;border:1px solid var(--line);border-radius:99px;padding:.3rem .8rem}.state::before{content:"";display:inline-block;width:.5rem;height:.5rem;border-radius:50%;margin-right:.45rem;background:var(--good)}
.state.busy::before{background:var(--accent);box-shadow:0 0 10px var(--accent);animation:blink 1.2s infinite}.state.off::before{background:var(--dim)}
main{max-width:78rem;margin:0 auto;padding:0 1.2rem 4rem}
.hero{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-items:center;gap:2rem;padding:2rem 0 .6rem}
.eyebrow{font:600 12px var(--mono);letter-spacing:.14em;text-transform:uppercase;margin:0 0 1rem}.eyebrow::before{content:"///";color:var(--accent);margin-right:.7rem}
.hero h1{font-size:clamp(2.6rem,6vw,4.6rem);line-height:.96;letter-spacing:-.065em;font-weight:600;margin:0 0 1.4rem}.hero h1 i{font-style:normal;color:var(--accent)}
.rack{width:100%;max-height:30rem;overflow:visible}.rack .orbit{fill:none;stroke:var(--line)}.rack .arc{fill:none;stroke:var(--accent);stroke-width:1.5}
.unit polygon{stroke:rgba(0,0,0,.55);stroke-width:1}.unit .top{fill:#3a3530}.unit .front{fill:#2b2723}.unit .side{fill:#1f1c19}.unit text{fill:var(--dim);font:600 12px var(--mono)}.unit .lamp{fill:#514a43}
.unit.wait .lamp{fill:#a8552f}.unit.busy .top{fill:#fff8ee}.unit.busy .front{fill:#e6dccd}.unit.busy .side{fill:#c4b8a7}.unit.busy text{fill:#141311}.unit.busy .lamp{fill:var(--accent);animation:blink 1s steps(2,start) infinite}
.unit.busy .lamp+.lamp{animation-delay:.33s}.unit.busy .lamp+.lamp+.lamp{animation-delay:.66s}.unit.busy{animation:float 3.2s ease-in-out infinite}
.gate{margin:12vh auto;max-width:25rem}h1{font-size:1.8rem;letter-spacing:-.04em}
h2{font-size:clamp(1.6rem,3vw,2.1rem);font-weight:600;letter-spacing:-.05em;margin:3rem 0 1rem}h2::after{content:".";color:var(--accent)}
h3{font-size:1rem;letter-spacing:-.02em;margin:.1rem 0 .8rem}
.card,.command{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:1.2rem;margin-bottom:.8rem;overflow-x:auto}
.command label{display:block;font-weight:600;margin-bottom:.5rem}
.who{display:flex;align-items:center;gap:.9rem}.who h3{margin:0;font-size:1.5rem;letter-spacing:-.04em}.who span{color:var(--dim);font-size:.85rem}
.novo{width:5.2rem;height:5.2rem;flex:none;border-radius:50%;border:2px solid var(--accent)}.novo .eyes{transform-origin:60px 60px;animation:wink 5s infinite}
.bubble{margin:1rem 0;padding:.8rem 1rem;background:var(--cream);color:#141311;border-radius:4px 16px 16px 16px;white-space:pre-wrap;word-break:break-word;max-height:18rem;overflow-y:auto}.bubble .dim{color:#6b625a}.bubble a{color:#a8400f}
.orders{margin-top:.9rem;color:var(--dim)}.orders ol{list-style:none;margin:.6rem 0 0;padding:0;max-height:16rem;overflow-y:auto;font:12px/1.6 var(--mono)}
.orders li{display:grid;grid-template-columns:5rem minmax(0,1fr);gap:0 .6rem;padding:.45rem 0;border-top:1px solid var(--line)}.orders time{color:var(--accent)}.orders b{color:var(--ink);overflow-wrap:anywhere}.orders span{grid-column:2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.quick{margin-bottom:.4rem}.console+div ol,.split ol li form{display:block}.split ol li form button{margin:.2rem 0 .5rem;padding:.2rem .8rem;min-height:0}
textarea,input{width:100%;border:1px solid var(--line);border-radius:12px;padding:.75rem .9rem;font:inherit;color:var(--ink);background:#100f0d}
textarea{font:14px var(--mono);caret-color:var(--accent)}textarea:focus{border-color:var(--accent)}
button{font:inherit;font-size:.88rem;font-weight:500;cursor:pointer;border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:99px;padding:.45rem 1rem;margin:.6rem .35rem 0 0;transition:background .15s,color .15s}
button:hover{background:var(--cream);border-color:var(--cream);color:#141311}button.go{background:var(--cream);border-color:var(--cream);color:#141311;font-weight:600}button.go:hover{background:var(--accent);border-color:var(--accent)}
.pipeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr));gap:1px;margin:1rem 0;background:var(--line);border:1px solid var(--line);border-radius:18px;overflow:hidden}
.pipeline a{background:var(--panel);padding:.9rem 1rem;text-decoration:none;color:var(--ink)}.pipeline a:hover{background:var(--raised)}
.pipeline b{display:block;font-size:2.2rem;line-height:1.1;font-weight:600;letter-spacing:-.06em}.pipeline span{color:var(--dim);font:11px var(--mono);text-transform:uppercase;letter-spacing:.06em}
.head{display:flex;align-items:baseline;gap:1rem;flex-wrap:wrap}.head p{margin:0}
.grid{display:grid;gap:.8rem;grid-template-columns:repeat(auto-fit,minmax(20rem,1fr));counter-reset:agent}
.agent{counter-increment:agent;background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:1.1rem;display:flex;flex-direction:column;gap:.7rem;min-width:0}
.agent::before{content:"/// 0" counter(agent);font:600 11px var(--mono);letter-spacing:.14em;color:var(--accent)}
.agent.busy{border-color:var(--accent);background:linear-gradient(165deg,#3a1f13,var(--panel) 55%)}
.agent header{display:flex;align-items:center;gap:.8rem}.agent header div{flex:1;min-width:0}.agent h3{margin:0;font-size:1.35rem;letter-spacing:-.04em}.agent header span{display:block;color:var(--dim);font-size:.82rem}
.agent i{width:3rem;height:3rem;flex:none;display:grid;place-items:center;border-radius:12px;background:var(--cream)}
.agent i svg{width:1.5rem;height:1.5rem;fill:none;stroke:#141311;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.agent.busy i{background:var(--accent)}
.agent em{font:normal 11px var(--mono);text-transform:uppercase;letter-spacing:.06em;border:1px solid var(--line);border-radius:99px;padding:.15rem .6rem;color:var(--dim);white-space:nowrap}
.agent.busy em{background:var(--accent);border-color:var(--accent);color:#141311;font-weight:700}.agent.wait em{color:var(--accent);border-color:var(--accent)}.agent.ask em{background:var(--cream);color:#141311}
.now{margin:0}.now b{display:block;font-weight:600}.now span{display:block;color:var(--dim);font-size:.84rem;overflow-wrap:anywhere}
.term{list-style:none;margin:0;padding:.65rem .75rem;background:#100f0d;border-radius:10px;font:11.5px/1.75 var(--mono);color:#c9c1b9;min-height:6.6rem}
.term li{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.term time{color:var(--accent)}.busy .term li:last-child::after{content:"\\2588";color:var(--accent);animation:blink 1s step-end infinite;margin-left:.3rem}
.agent footer{display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem;margin-top:auto}.agent footer details{color:var(--dim);font-size:.8rem;margin-top:.9rem;min-width:0}.agent footer button{margin:.5rem 0 0;background:var(--cream);color:#141311;border-color:var(--cream);white-space:nowrap}.agent footer button:hover{background:var(--accent);border-color:var(--accent)}
.split{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:.8rem;align-items:start}
.split.even{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.split.even .card{margin:0;height:100%}
.routes{list-style:none;margin:0;padding:0}.routes li{display:grid;grid-template-columns:9rem minmax(0,1fr);gap:0 .7rem;padding:.5rem 0;border-top:1px solid var(--line)}
.routes b{font-weight:600}.routes span{font:12px var(--mono);color:var(--accent);overflow-wrap:anywhere}.routes small{grid-column:2;color:var(--dim)}
.cols{display:flex;align-items:flex-end;gap:2px;height:7rem;border-bottom:1px solid var(--line)}.cols span{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:2px}.cols span:hover{background:var(--raised)}
.cols i{display:block;background:#c9c1b9;border-radius:4px 4px 0 0}.cols i.bad{background:var(--accent)}
.axis{display:flex;justify-content:space-between;margin:.35rem 0 0;color:var(--dim);font:11px var(--mono)}
.console ol{list-style:none;margin:0;padding:.8rem 1rem;background:#100f0d;border:1px solid var(--line);border-radius:18px;font:12px/1.8 var(--mono);max-height:25rem;overflow-y:auto}
.console li{display:flex;gap:.7rem}.console time{color:var(--accent)}.console b{font-weight:600;flex:0 0 7.5rem}.console span{min-width:0;overflow-wrap:anywhere;color:#c9c1b9}.console .err span{color:var(--bad)}.console a{color:var(--cream)}
.pill{display:inline-block;font:11.5px var(--mono);border-radius:99px;padding:.05rem .55rem;background:var(--raised);color:var(--dim)}
.done{color:var(--good)}.failed{color:var(--bad)}.queued,.running,.building{color:var(--accent)}.awaiting_approval{color:var(--cream)}
.dim,.empty{color:var(--dim);font-size:.86rem}.ok{color:var(--good)}.bad{color:var(--bad)}
.filtered input.f{position:absolute;opacity:0;width:1px;height:1px}
.filtered label{display:inline-block;cursor:pointer;border:1px solid var(--line);border-radius:99px;padding:.25rem .85rem;margin:0 .35rem .5rem 0;font-size:.84rem}.filtered label b{font-family:var(--mono);color:var(--dim);margin-left:.2rem}
.filtered input:checked+label{background:var(--cream);border-color:var(--cream);color:#141311}.filtered input:checked+label b{color:#141311}.filtered input:focus-visible+label{outline:2px solid var(--accent)}
.f-ai:checked~.list li:not(.k-ai),.f-dotnet:checked~.list li:not(.k-dotnet),.f-fullstack:checked~.list li:not(.k-fullstack),.f-backend:checked~.list li:not(.k-backend),.f-cloud:checked~.list li:not(.k-cloud),.f-other:checked~.list li:not(.k-other){display:none}
.list{list-style:none;margin:0;padding:0;max-height:36rem;overflow-y:auto}.list li{display:flex;gap:.9rem;padding:.8rem 0;border-top:1px solid var(--line)}
.list div{min-width:0}.list b a{color:var(--ink);text-decoration:none;font-size:1.02rem}.list b a:hover{color:var(--accent)}.list div>span{display:block;color:var(--dim);font-size:.83rem;overflow-wrap:anywhere}.list p{margin:.3rem 0;white-space:pre-wrap}
.score{flex:0 0 3rem;height:2rem;display:grid;place-items:center;border-radius:8px;background:var(--raised);color:var(--dim);font:600 12px var(--mono)}
.score.good{background:var(--accent);color:#141311}.score.new{color:var(--cream);border:1px solid var(--line)}
pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:.6rem 0 0}summary{cursor:pointer}
.meters{display:grid;gap:1rem 1.5rem;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));margin:.9rem 0}
.meter p{display:flex;justify-content:space-between;gap:.6rem;margin:0 0 .3rem}.meter span{font:12px var(--mono);color:var(--dim)}.meter small{color:var(--dim);overflow-wrap:anywhere}
.meter>i{display:block;height:.45rem;border-radius:99px;background:#100f0d;overflow:hidden}.meter i i{display:block;height:100%;background:var(--accent)}.meter.full span{color:var(--bad)}.meter.full i i{background:var(--bad)}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:.5rem;text-align:left;vertical-align:top;word-break:break-word}th{color:var(--dim);font:11px var(--mono);text-transform:uppercase;letter-spacing:.06em;white-space:nowrap}
ol.log{list-style:none;margin:.6rem 0 0;padding:0;border-left:2px solid var(--line)}ol.log li{padding:.2rem 0 .2rem .7rem;word-break:break-word}
li.step{font-weight:600}li.source,li.ai,li.found,li.note{font-size:.88rem}.log time{color:var(--accent);font:11px var(--mono);margin-right:.4rem}
@keyframes blink{50%{opacity:.25}}@keyframes wink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.1)}}@keyframes float{50%{transform:translateY(-4px)}}
@media(max-width:900px){body>aside{flex-wrap:wrap;gap:.3rem .8rem;padding:.6rem 1rem .3rem;justify-content:space-between}.state{order:0}nav{flex-basis:100%}html{scroll-padding-top:7rem}
.hero{grid-template-columns:minmax(0,1fr);padding:1.5rem 0 .6rem}.rack{max-height:19rem}.split,.split.even{grid-template-columns:minmax(0,1fr)}.grid{grid-template-columns:minmax(0,1fr)}.console b{flex-basis:5.5rem}}
@media(max-width:640px){body{font-size:16px}main{padding:0 .8rem 3rem}nav a{padding:.65rem .75rem}.brand{font-size:1rem}.novo{width:4.2rem;height:4.2rem}
button{min-height:44px;margin:0}.command button{width:100%;margin-top:.5rem}.quick{display:flex;flex-wrap:wrap;gap:.5rem}.quick button{flex:1 1 9rem}.quick a{width:100%;text-align:center;padding:.6rem}
.pipeline{grid-template-columns:repeat(2,minmax(0,1fr))}.pipeline a:last-child:nth-child(odd){grid-column:span 2}.filtered label{padding:.6rem .9rem}summary{padding:.35rem 0}
.agent footer{flex-direction:column}.agent footer form,.agent footer button{width:100%}.routes li{grid-template-columns:minmax(0,1fr)}.routes small{grid-column:1}
.console li{flex-wrap:wrap;gap:0 .6rem;padding:.3rem 0;border-bottom:1px solid var(--line)}.console span{flex-basis:100%}
table,tbody,tr,td{display:block;width:100%}tr:first-child{display:none}tr{border-bottom:1px solid var(--line);padding:.5rem 0}td{border:0;padding:.1rem 0}td::before{content:attr(data-h) ": ";color:var(--dim);font-size:.8rem}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation:none!important}}`;
