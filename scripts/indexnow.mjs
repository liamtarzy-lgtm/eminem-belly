// node scripts/indexnow.mjs [url ...]
// Tells IndexNow engines (Bing, Yandex, Seznam, Naver) that public pages changed.
// With no arguments it submits every URL in the production sitemap.
// The key is public by design: it must be served at https://songranker.com/<key>.txt.
const host = "songranker.com";
const key = "7a7b475257dc207534567e9d3fc374d6";
const keyLocation = `https://${host}/${key}.txt`;

let urls = process.argv.slice(2);
if (urls.length === 0) {
  const xml = await (await fetch(`https://${host}/sitemap.xml`)).text();
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}
urls = urls.filter((u) => new URL(u).host === host);
if (urls.length === 0) throw Error("No songranker.com URLs to submit");

const served = await fetch(keyLocation);
if (!served.ok || (await served.text()).trim() !== key) {
  throw Error(`Key file is not live at ${keyLocation}; deploy first`);
}

const response = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host, key, keyLocation, urlList: urls }),
});
console.log(`IndexNow: HTTP ${response.status} for ${urls.length} URLs`);
if (response.status >= 300) {
  console.log(await response.text());
  process.exitCode = 1;
}
