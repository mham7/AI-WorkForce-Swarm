// The page's look. System fonts only: the page loads nothing from outside.
export const CSS = `:root{--ground:#f2f4f8;--panel:#fff;--ink:#152033;--dim:#5d6a80;--line:#dde3ec;--navy:#111c33;--blue:#2350d8;--green:#0b7a55;--amber:#a35c00;--red:#c0283c}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:6.5rem}
body{margin:0;background:var(--ground);color:var(--ink);font:15px/1.55 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--navy);color:#fff;padding:.7rem max(1rem,calc(50% - 36rem)) 0}
.brand{display:flex;align-items:center;gap:.8rem;flex-wrap:wrap;font-size:1.2rem;font-weight:650}
.state{font-size:.8rem;font-weight:500;color:#c5cfe2}.state::before{content:"";display:inline-block;width:.55rem;height:.55rem;border-radius:50%;margin-right:.35rem;background:#4fd39a}
.state.busy::before{background:#ffc24b}.state.off::before{background:#8b96ad}
nav{display:flex;gap:1.4rem;overflow-x:auto;margin-top:.4rem}nav a{color:#c5cfe2;text-decoration:none;padding:.5rem 0;white-space:nowrap;border-bottom:2px solid transparent}nav a:hover{color:#fff;border-color:#7ea0ff}
main{max-width:74rem;margin:0 auto;padding:1.2rem 1rem 3rem}
h1{font-size:1.5rem;margin:0 0 1rem}h2{font-size:1.15rem;font-weight:650;margin:2rem 0 .7rem}
a{color:var(--blue);overflow-wrap:anywhere}:focus-visible{outline:3px solid #7ea0ff;outline-offset:2px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:1rem;margin-bottom:.7rem;overflow-x:auto}
.gate{max-width:25rem;margin-top:12vh}
.stats{display:grid;gap:1px;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-bottom:.7rem}
.stat{background:var(--panel);padding:.8rem 1rem;text-decoration:none;color:var(--ink)}.stat b{display:block;font-size:1.7rem;font-weight:650;line-height:1.2}.stat span{color:var(--dim);font-size:.85rem}
textarea,input{width:100%;border:1px solid var(--line);border-radius:8px;padding:.65rem .75rem;font:inherit;color:var(--ink);background:#fbfcfe}
button{font:inherit;font-weight:500;cursor:pointer;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:7px;padding:.4rem .85rem;margin:.5rem .4rem 0 0}
button:hover{border-color:var(--blue);color:var(--blue)}button.go{background:var(--blue);border-color:var(--blue);color:#fff}button.go:hover{background:#1b3fae;color:#fff}
.actions a{display:inline-block;margin-top:.5rem}
.say{white-space:pre-wrap;word-break:break-word;border-left:3px solid var(--blue)}
.pill{display:inline-block;font-size:.75rem;border-radius:5px;padding:.05rem .45rem;background:#eaeef5;color:var(--dim)}
.done{color:var(--green)}.failed{color:var(--red)}.queued,.running,.building{color:var(--amber)}.awaiting_approval{color:var(--blue)}
.dim,.empty{color:var(--dim);font-size:.88rem}.ok{color:var(--green)}.bad{color:var(--red)}
.grid{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr))}.grid .card{margin:0;border-top:3px solid var(--line)}
.grid .worker.busy{border-top-color:#f0a000}.worker h3{margin:0 0 .3rem;font-size:1rem}.worker p{margin:.35rem 0}
.list{list-style:none;margin:0;padding:0;max-height:34rem;overflow-y:auto}.list li{display:flex;gap:.8rem;padding:.6rem 0;border-bottom:1px solid var(--line)}.list li:last-child{border:0}
.list div{min-width:0}.list div>span{display:block;color:var(--dim);font-size:.85rem;overflow-wrap:anywhere}.list p{margin:.3rem 0;white-space:pre-wrap}
.score{flex:0 0 2.8rem;height:1.7rem;display:grid;place-items:center;border-radius:6px;background:#eaeef5;color:var(--dim);font-size:.8rem;font-weight:650}
.score.good{background:#dcf3e9;color:var(--green)}.score.new{background:#e5ecff;color:var(--blue)}
pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:.6rem 0 0}summary{cursor:pointer}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:.45rem;text-align:left;vertical-align:top;word-break:break-word}th{color:var(--dim);font-weight:500;white-space:nowrap}
ol.log{list-style:none;margin:.6rem 0 0;padding:0;border-left:2px solid var(--line)}ol.log li{padding:.2rem 0 .2rem .7rem;word-break:break-word}
li.step{font-weight:600}li.source,li.ai,li.found,li.note{font-size:.9rem}li time{color:var(--dim);font-size:.75rem;margin-right:.4rem}
@media(max-width:640px){table,tbody,tr,td{display:block;width:100%}tr:first-child{display:none}tr{border-bottom:1px solid var(--line);padding:.5rem 0}td{border:0;padding:.1rem 0}td::before{content:attr(data-h) ": ";color:var(--dim);font-size:.8rem}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
