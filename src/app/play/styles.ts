export const commonStyles = `
:root {color-scheme:dark;--coral:#ff6059;--muted:#adaeb7;background:#0b0b0d;color:#fafafa}
* {box-sizing:border-box}
[hidden] {display:none!important}
body {font:16px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;margin:0;-webkit-font-smoothing:antialiased}
main {margin:auto;padding:max(8px,env(safe-area-inset-top)) clamp(16px,5vw,28px) max(24px,env(safe-area-inset-bottom))}
a,button {color:inherit;text-decoration:none;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
a:focus-visible,button:focus-visible {outline:3px solid white;outline-offset:3px}
header {display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #28282d;height:60px}
header a {display:flex;align-items:center;min-height:44px;font-size:14px;font-weight:600;color:#d0d0d5}
.logo {font-size:21px;color:white;font-weight:800;letter-spacing:-1px}
.logo span,h1 span {color:var(--coral)}
header b {font-size:11px;text-transform:uppercase;letter-spacing:1.6px;color:var(--coral)}
h1 {font-size:clamp(32px,9vw,44px);line-height:1.1;letter-spacing:-.055em;margin:32px 0 8px;font-weight:800;outline:none}
p {margin:0;color:var(--muted);font-size:15px;line-height:1.5}
.picker {max-width:720px}
.artists {display:grid;grid-template-columns:repeat(3,1fr);gap:20px 12px}
.artists a {text-align:center;font-size:clamp(13px,3.45vw,16px);font-weight:650;letter-spacing:-.02em}
.portrait {position:relative;display:grid;place-items:center;aspect-ratio:1;margin-bottom:9px;border-radius:16px;font-weight:900;font-size:2em;
  color:var(--tint);background:radial-gradient(ellipse at bottom left,#16161ade,transparent),linear-gradient(140deg,var(--tint),#1d1c25 75%)}
.portrait::after {content:"";position:absolute;inset:0;border-radius:inherit;background:var(--portrait) center/cover;box-shadow:inset 0 0 0 1px #ffffff15}
a:active .portrait {transform:scale(.96)}
@media(min-width:600px){.artists {grid-template-columns:repeat(4,1fr);gap:24px 18px}}
@media(hover:hover){.artists a:hover,header a:hover {color:var(--coral)}}
`;

export const pickerStyles = `
.search {margin-top:20px;display:flex;align-items:center;gap:10px;padding:0 6px 0 16px;
  background:#1c1c20;border-radius:15px;border:1px solid #353539;color:var(--muted)}
.search:focus-within {border-color:var(--coral)}
.search input {appearance:none;font:inherit;border:0;outline:none;flex:1;min-width:0;
  height:52px;background:none;color:white;padding:0}
.search input::placeholder {color:var(--muted)}
.search input::-webkit-search-cancel-button {display:none}
.picker button {border:0;background:none;min-height:44px;min-width:44px;font:inherit;padding:0}
#clear {place-items:center}
#clear:not([hidden]) {display:grid}
#featured h2 {font-size:16px;letter-spacing:-.02em;margin:26px 0 14px}
#status:not(:empty),.error {margin-top:18px}
#retry,.error a {color:var(--coral);font-weight:600}
#results:not(:empty) {margin-top:10px}
#results a {display:flex;align-items:center;gap:14px;min-height:72px;padding:10px 4px;border-bottom:1px solid #26262a;font-weight:650}
#results a:after {content:"";width:8px;height:8px;transform:rotate(-45deg);border-right:2px solid #9696a3;
  border-bottom:2px solid #9696a3;margin:0 8px 0 auto;flex:none}
#results a:is(:active,:hover) {color:var(--coral)}
#results img {width:48px;height:48px;border-radius:50%;object-fit:cover;background:#232327;flex:none}
#results span {overflow-wrap:anywhere}
#results small {display:block;font-weight:400;color:var(--muted);margin-top:3px}
`;

export const roundStyles = `
.round {max-width:530px;--gap:clamp(16px,3.5vh,32px)}
.artist {display:flex;align-items:center;gap:11px;margin:var(--gap) 0 13px;font-size:18px;letter-spacing:-.03em}
.artist .portrait {border-radius:50%;width:40px;margin:0;font-size:16px}
#progress {margin-left:auto;color:var(--muted);font-size:14px;letter-spacing:0;flex:none}
#name,.full {overflow-wrap:anywhere}
.artist .portrait {flex:none}
.meter {display:flex;gap:5px}
.meter i {background:#303036;border-radius:4px;flex:1;height:4px}
.meter .placed {background:var(--coral)}
.meter .active {background:#ffaaa5}
.round h1 {margin:var(--gap) 0;font-size:clamp(29px,8.7vw,39px)}
button,.full {border:none;font:inherit;font-weight:650;display:flex;align-items:center;justify-content:center;gap:9px;background:none;padding:0;
  border-radius:15px;min-height:48px;width:100%}
button:disabled {color:#676771;cursor:default}
.choice {background:linear-gradient(110deg,#232327,#17171b);border:1px solid #353539;text-align:left;
  min-height:clamp(126px,19vh,170px);padding:18px clamp(12px,4vw,24px);gap:clamp(14px,5vw,24px);justify-content:start;border-radius:21px}
.choice:active,button:active:not(:disabled),.full:active {transform:scale(.98);border-color:var(--coral)}
.record {flex:none;position:relative;width:31%;aspect-ratio:1.18}
.record::before {content:"";position:absolute;inset:0 0 0 auto;aspect-ratio:1;border-radius:50%;box-shadow:0 4px 9px #0009,0 0 0 1px #ffffff24;
  background:radial-gradient(circle,#191919 3%,#ffbc96 4%,#fb5d54 19%,#111 20% 21%,transparent 22%),
  repeating-radial-gradient(#ffffff11 0 .5px,#0004 1px 2px),
  conic-gradient(#101015,#606067 14%,#16161a 21%,#09090b 32%,#6d6d77 42%,#141417 53%,#39393d 63%,#09090d 79%,#66666a 89%,#101015)}
.record::after {content:"";position:absolute;inset:0 auto 0 0;aspect-ratio:1;background:var(--cover,none) center/cover;border-radius:6px}
.track {display:block;overflow-wrap:anywhere;min-width:0}
strong {display:block;font-size:clamp(19px,5.5vw,26px);letter-spacing:-.035em;line-height:1.12;font-weight:750}
small {display:block;color:var(--muted);font-size:14px;font-weight:450;margin-top:6px;line-height:1.3}
.divider {position:relative;display:grid;place-items:center;margin:-13px auto;z-index:1;width:40px;height:40px;
  font-weight:900;letter-spacing:-.06em;font-style:italic;font-size:13px;border:1px solid #3d3d43;border-radius:50%;background:#0b0b0d}
#tie,.full {background:#1c1c20;border:1px solid #313136;margin-top:var(--gap);min-height:52px}
.controls {display:flex;justify-content:center;gap:22px;margin-top:8px}
.controls button {width:auto;color:#c4c4cb;font-size:14px;padding:0 14px}
.controls button:disabled {color:#686873}
ol {padding:0;margin:0;list-style:none}
li {display:flex;align-items:center;gap:12px;padding:9px 0;min-height:66px}
li+li {border-top:1px solid #26262a}
li b {width:26px;flex:none;text-align:center;color:#aaaab1;font-size:18px}
li.winner b {color:var(--coral)}
li .record {width:50px;aspect-ratio:1}
li .record::before {box-shadow:none}
li strong {font-size:18px}
li small {font-size:13px;margin-top:3px}
#share {background:var(--coral);color:#160605;margin-top:18px;min-height:54px}
#notice:not(:empty) {margin-top:12px;text-align:center;color:var(--muted);font-size:14px}
#manual {margin-top:10px;width:100%;font:inherit}
.full {margin-top:12px}
@media(hover:hover){button:enabled:hover,.full:hover {border-color:var(--coral);filter:brightness(1.15)}}
@media(max-height:700px){
  .round {--gap:16px}
  .round header {height:48px}
  .choice {min-height:116px;padding-block:12px}
  .round h1 {font-size:30px}
  li {min-height:52px;padding:6px 0}
  li .record {width:39px}
  li strong {font-size:16px}
  li small {display:none}
}
@media(prefers-reduced-motion:no-preference){
  .choice .track,.choice .record,li {animation:enter .18s ease-out}
  @keyframes enter {from {opacity:.5;transform:translateY(4px)}}
}
`;
