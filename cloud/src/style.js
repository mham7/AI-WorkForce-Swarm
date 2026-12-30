// The page's look: a control room for the agents. System fonts and CSS only: the page loads and runs nothing.
export const CSS = `:root{color-scheme:dark;--ground:#070b13;--panel:#0d1422;--raised:#121b2d;--line:#1f2c45;--ink:#dbe6f8;--dim:#8496b5;--cyan:#3ee6c4;--violet:#9a8cff;--amber:#ffbb52;--rose:#ff7189;--sky:#5cc4ff;--mono:"Cascadia Mono",Consolas,ui-monospace,monospace}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:1rem}
body{margin:0;background:var(--ground) linear-gradient(rgba(92,196,255,.045) 1px,transparent 1px) 0 0/100% 32px;color:var(--ink);font:15px/1.55 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
a{color:var(--sky);overflow-wrap:anywhere}:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
body>aside{position:fixed;inset:0 auto 0 0;width:13.5rem;background:#0a101c;border-right:1px solid var(--line);padding:1.3rem 1rem;z-index:2}
.brand{font-size:1.15rem;font-weight:700;line-height:1.3}
.state{margin:.8rem 0 1.4rem;font:12px var(--mono);color:var(--dim)}.state::before{content:"";display:inline-block;width:.55rem;height:.55rem;border-radius:50%;margin-right:.45rem;background:var(--cyan);box-shadow:0 0 10px var(--cyan)}
.state.busy::before{background:var(--amber);box-shadow:0 0 10px var(--amber);animation:blink 1.2s infinite}.state.off::before{background:var(--dim);box-shadow:none}
nav a{display:block;color:var(--dim);text-decoration:none;padding:.45rem .6rem;border-radius:6px}nav a:hover{color:var(--ink);background:var(--raised)}
main{margin-left:13.5rem;padding:1.3rem 1.5rem 4rem;max-width:88rem}
.gate{margin:12vh auto;max-width:25rem}h1{font-size:1.4rem}h2{font-size:1.05rem;font-weight:650;margin:2rem 0 .7rem}
.card,.command{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:1rem;margin-bottom:.7rem;overflow-x:auto}
.command{border-color:#2b4470;box-shadow:0 0 40px -18px var(--sky)}.command label{display:block;font-weight:650;margin-bottom:.5rem}
textarea,input{width:100%;border:1px solid var(--line);border-radius:8px;padding:.65rem .75rem;font:inherit;color:var(--ink);background:#080d17}
textarea{font:14px var(--mono);caret-color:var(--cyan)}
button{font:inherit;font-size:.88rem;font-weight:550;cursor:pointer;border:1px solid var(--line);background:var(--raised);color:var(--ink);border-radius:7px;padding:.4rem .8rem;margin:.5rem .4rem 0 0}
button:hover{border-color:var(--cyan);box-shadow:0 0 14px -4px var(--cyan)}button.go{background:var(--cyan);border-color:var(--cyan);color:#04130f;font-weight:700}
.say{white-space:pre-wrap;word-break:break-word;border-left:3px solid var(--cyan)}
.pipeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(7.5rem,1fr));gap:.5rem;margin:1rem 0}
.pipeline a{position:relative;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:.6rem .8rem;text-decoration:none;color:var(--ink)}
.pipeline b{display:block;font:600 1.6rem/1.2 var(--mono);color:var(--cyan)}.pipeline span{color:var(--dim);font-size:.8rem}
.head{display:flex;align-items:baseline;gap:1rem;flex-wrap:wrap}.head p{margin:0}
.grid{display:grid;gap:.8rem;grid-template-columns:repeat(auto-fit,minmax(19rem,1fr))}
.agent{--c:var(--sky);background:linear-gradient(170deg,color-mix(in srgb,var(--c) 9%,var(--panel)),var(--panel) 55%);border:1px solid var(--line);border-radius:14px;padding:.9rem;display:flex;flex-direction:column;gap:.6rem;min-width:0}
.hunter{--c:var(--cyan)}.closer{--c:var(--rose)}.analyst{--c:var(--violet)}.builder{--c:var(--amber)}.desk{--c:var(--sky)}
.agent.busy{border-color:var(--c);box-shadow:0 0 30px -10px var(--c)}
.agent header{display:flex;align-items:center;gap:.7rem}.agent header div{flex:1;min-width:0}.agent h3{margin:0;font-size:1.05rem}.agent header span{display:block;color:var(--dim);font-size:.8rem}
.agent i{position:relative;width:2.9rem;height:2.9rem;flex:none;display:grid;place-items:center;border-radius:50%}
.agent i::before{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid color-mix(in srgb,var(--c) 35%,transparent)}
.agent.busy i::before{border-color:color-mix(in srgb,var(--c) 20%,transparent);border-top-color:var(--c);animation:spin 1.1s linear infinite}
svg{width:1.4rem;height:1.4rem;fill:none;stroke:var(--c);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.agent em{font:normal 11.5px var(--mono);border:1px solid var(--line);border-radius:5px;padding:.1rem .45rem;color:var(--dim);white-space:nowrap}
.agent.busy em{color:var(--c);border-color:var(--c)}.agent.wait em{color:var(--amber)}.agent.ask em{color:var(--violet);border-color:var(--violet)}
.now{margin:0}.now b{display:block;font-weight:600}.now span{display:block;color:var(--dim);font-size:.83rem;overflow-wrap:anywhere}
.term{list-style:none;margin:0;padding:.55rem .65rem;background:#060a12;border:1px solid var(--line);border-radius:8px;font:11.5px/1.7 var(--mono);color:#a9bbd9;min-height:6.4rem}
.term li{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.term time{color:var(--c)}.busy .term li:last-child::after{content:"\\2588";color:var(--c);animation:blink 1s step-end infinite;margin-left:.3rem}
.agent footer{display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem;margin-top:auto}.agent footer details{color:var(--dim);font-size:.8rem;margin-top:.8rem;min-width:0}.agent footer button{margin:.5rem 0 0;border-color:var(--c);white-space:nowrap}
.split{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:.8rem;align-items:start}
.console ol{list-style:none;margin:0;padding:.7rem .8rem;background:#050910;border:1px solid var(--line);border-radius:10px;font:12px/1.75 var(--mono);max-height:24rem;overflow-y:auto}
.console li{--c:var(--sky);display:flex;gap:.6rem}.console time{color:var(--dim)}.console b{color:var(--c);font-weight:600;flex:0 0 7.5rem}.console span{min-width:0;overflow-wrap:anywhere}.console .err span{color:var(--rose)}
.pill{display:inline-block;font:11.5px var(--mono);border-radius:5px;padding:.05rem .45rem;background:var(--raised);color:var(--dim)}
.done{color:var(--cyan)}.failed{color:var(--rose)}.queued,.running,.building{color:var(--amber)}.awaiting_approval{color:var(--violet)}
.dim,.empty{color:var(--dim);font-size:.85rem}.ok{color:var(--cyan)}.bad{color:var(--rose)}
.filtered input.f{position:absolute;opacity:0;width:1px;height:1px}
.filtered label{display:inline-block;cursor:pointer;border:1px solid var(--line);border-radius:999px;padding:.2rem .75rem;margin:0 .35rem .5rem 0;font-size:.83rem;color:var(--dim)}.filtered label b{font-family:var(--mono);color:var(--ink)}
.filtered input:checked+label{background:var(--cyan);border-color:var(--cyan);color:#04130f}.filtered input:checked+label b{color:#04130f}.filtered input:focus-visible+label{outline:2px solid var(--sky)}
.f-ai:checked~.list li:not(.k-ai),.f-dotnet:checked~.list li:not(.k-dotnet),.f-fullstack:checked~.list li:not(.k-fullstack),.f-backend:checked~.list li:not(.k-backend),.f-cloud:checked~.list li:not(.k-cloud),.f-other:checked~.list li:not(.k-other){display:none}
.list{list-style:none;margin:0;padding:0;max-height:36rem;overflow-y:auto}.list li{display:flex;gap:.8rem;padding:.65rem 0;border-top:1px solid var(--line)}
.list div{min-width:0}.list div>span{display:block;color:var(--dim);font-size:.83rem;overflow-wrap:anywhere}.list p{margin:.3rem 0;white-space:pre-wrap}
.score{flex:0 0 2.8rem;height:1.7rem;display:grid;place-items:center;border-radius:6px;background:var(--raised);color:var(--dim);font:600 12px var(--mono)}
.score.good{background:var(--cyan);color:#04130f}.score.new{color:var(--sky);border:1px solid #2b4470}
pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:.6rem 0 0}summary{cursor:pointer}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:.45rem;text-align:left;vertical-align:top;word-break:break-word}th{color:var(--dim);font-weight:500;white-space:nowrap}
ol.log{list-style:none;margin:.6rem 0 0;padding:0;border-left:2px solid var(--line)}ol.log li{padding:.2rem 0 .2rem .7rem;word-break:break-word}
li.step{font-weight:600}li.source,li.ai,li.found,li.note{font-size:.88rem}.log time{color:var(--dim);font:11px var(--mono);margin-right:.4rem}
h3{font-size:.95rem;margin:.2rem 0 .5rem}
.meters{display:grid;gap:.9rem 1.4rem;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));margin:.8rem 0}
.meter p{display:flex;justify-content:space-between;gap:.6rem;margin:0 0 .25rem}.meter span{font:12px var(--mono);color:var(--cyan)}.meter small{color:var(--dim);overflow-wrap:anywhere}
.meter>i{display:block;height:.5rem;border-radius:99px;background:#060a12;border:1px solid var(--line);overflow:hidden}.meter i i{display:block;height:100%;background:var(--cyan)}
.meter.full span{color:var(--rose)}.meter.full i i{background:var(--rose)}
.split.even{grid-template-columns:minmax(0,1fr) minmax(0,1fr);margin-bottom:.1rem}.split.even .card{margin:0;height:100%}
.chain{display:flex;flex-direction:column;gap:.9rem}.chain span{position:relative;border:1px solid var(--line);border-radius:8px;padding:.35rem .65rem;background:#060a12}
.chain span+span::before{content:"";position:absolute;left:1rem;bottom:100%;width:2px;height:.9rem;background:repeating-linear-gradient(180deg,var(--sky) 0 4px,transparent 4px 8px);animation:flow .7s linear infinite}
.chain b{display:block;font:600 12px var(--mono)}.chain small{color:var(--dim)}.chain .live{border-color:var(--cyan);box-shadow:0 0 16px -4px var(--cyan)}.chain .live small{color:var(--cyan)}.chain .out{opacity:.55}
.cols{display:flex;align-items:flex-end;gap:2px;height:7rem;border-bottom:1px solid var(--line)}.cols span{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:2px}.cols span:hover{background:var(--raised)}
.cols i{display:block;background:var(--cyan);border-radius:4px 4px 0 0}.cols i.bad{background:var(--rose)}
.axis{display:flex;justify-content:space-between;margin:.3rem 0 0;color:var(--dim);font:11px var(--mono)}
@keyframes flow{to{background-position:0 8px}}
@keyframes spin{to{transform:rotate(1turn)}}@keyframes blink{50%{opacity:.2}}
@media(max-width:900px){html{scroll-padding-top:6.5rem}body>aside{position:sticky;top:0;width:auto;inset:0 0 auto;border:0;border-bottom:1px solid var(--line);padding:.7rem 1rem .3rem}.brand{display:inline-block;font-size:1rem}.state{display:inline-block;margin:0 0 0 .7rem}nav{display:flex;overflow-x:auto;margin-top:.3rem}nav a{white-space:nowrap}main{margin:0;padding:1rem}.split{grid-template-columns:minmax(0,1fr)}.grid{grid-template-columns:minmax(0,1fr)}.console b{flex-basis:5.5rem}}
@media(max-width:640px){table,tbody,tr,td{display:block;width:100%}tr:first-child{display:none}tr{border-bottom:1px solid var(--line);padding:.5rem 0}td{border:0;padding:.1rem 0}td::before{content:attr(data-h) ": ";color:var(--dim);font-size:.8rem}}
@media(max-width:900px){.split.even{grid-template-columns:minmax(0,1fr);gap:.7rem}}
@media(max-width:640px){body{font-size:16px}main{padding:.7rem .7rem 3rem}nav a{padding:.7rem .7rem}
button{min-height:44px;margin:0}.command form{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.5rem}.command form label,.command textarea{width:100%}.command form button{flex:1 1 9rem}.command form a{width:100%;text-align:center;padding:.6rem}
.pipeline{grid-template-columns:repeat(2,minmax(0,1fr))}.filtered label{padding:.6rem .9rem}summary{padding:.35rem 0}
.agent footer{flex-direction:column}.agent footer form,.agent footer button{width:100%}
.console li{flex-wrap:wrap;gap:0 .6rem;padding:.3rem 0;border-bottom:1px solid var(--line)}.console span{flex-basis:100%}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation:none!important}}`;
