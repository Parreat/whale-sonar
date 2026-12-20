// Collects market headlines from public RSS feeds into out/news.json.
// Run by .github/workflows/news.yml, which publishes the file to the news-data branch for the site to read.
// No dependencies: Node's fetch plus a small RSS/Atom reader.
import {mkdirSync, writeFileSync} from "node:fs";

const G = q => "https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q="+encodeURIComponent(q);
const CNBC = id => "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id="+id;
// [outlet, url, section]. Google News searches pull in Reuters, Bloomberg, AP and hundreds of others.
const FEEDS = [
  ["CNBC", CNBC(100003114), "general"],
  ["CNBC", CNBC(20910258), "general"],
  ["CNBC", CNBC(15839135), "earnings"],
  ["MarketWatch", "https://feeds.content.dowjones.io/public/rss/mw_topstories", "general"],
  ["MarketWatch", "https://feeds.content.dowjones.io/public/rss/mw_marketpulse", "general"],
  ["WSJ", "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", "general"],
  ["Financial Times", "https://www.ft.com/markets?format=rss", "general"],
  ["Seeking Alpha", "https://seekingalpha.com/market_currents.xml", "general"],
  ["Benzinga", "https://www.benzinga.com/feed", "general"],
  ["Fortune", "https://fortune.com/feed/fortune-feeds/?id=3230629", "general"],
  ["Investing.com", "https://www.investing.com/rss/news_25.rss", "general"],
  ["Investing.com", "https://www.investing.com/rss/news_1.rss", "forex"],
  ["Investing.com", "https://www.investing.com/rss/news_11.rss", "commodities"],
  ["PR Newswire", "https://www.prnewswire.com/rss/financial-services-latest-news/financial-services-latest-news-list.rss", "press"],
  ["Federal Reserve", "https://www.federalreserve.gov/feeds/press_all.xml", "forex"],
  ["SEC", "https://www.sec.gov/news/pressreleases.rss", "press"],
  ["Google News", G("site:reuters.com markets when:1d"), "general"],
  ["Google News", G("site:bloomberg.com markets when:1d"), "general"],
  ["Google News", G("stock market when:1d"), "general"],
  ["Google News", G("earnings beat OR miss OR guidance when:1d"), "earnings"],
  ["Google News", G("stock buyback OR \"stock split\" OR dividend when:1d"), "earnings"],
  ["Google News", G("merger OR acquisition OR takeover deal when:1d"), "merger"],
  ["Google News", G("\"unusual options activity\" OR \"options traders\" when:1d"), "options"],
  ["Google News", G("stock upgrade OR downgrade price target when:1d"), "general"],
  ["Google News", G("Fed OR inflation OR treasury yields OR dollar when:1d"), "forex"],
  ["Google News", G("oil OR gold OR copper OR natural gas prices when:1d"), "commodities"],
  ["Google News", G("bitcoin OR ethereum OR crypto market when:1d"), "crypto"],
  ["Google News", G("premarket movers OR stocks moving after hours when:1d"), "general"]
];

const ENT = {amp:"&", lt:"<", gt:">", quot:'"', apos:"'", nbsp:" "};
// Descriptions are often escaped HTML, so decode entities before stripping tags.
const clean = s => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m)
  .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const tag = (x, t) => (x.match(new RegExp("<"+t+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+t+">", "i")) || [])[1] || "";
const attr = (x, t, a) => (x.match(new RegExp("<"+t+"\\b[^>]*?\\b"+a+"=\"([^\"]+)\"", "i")) || [])[1] || "";

export function parse(xml, src, cat){
  return xml.split(/<item[\s>]|<entry[\s>]/).slice(1).map(it => {
    let h = clean(tag(it, "title")), s = src;
    const u = clean(tag(it, "link")) || attr(it, "link", "href");
    // Google News titles end in " - Outlet"; credit the real outlet.
    if (src === "Google News"){ const m = h.match(/^(.*) - ([^-]{2,60})$/); if (m){ h = m[1].trim(); s = m[2].trim(); } }
    const t = Date.parse(clean(tag(it, "pubDate") || tag(it, "published") || tag(it, "updated") || tag(it, "dc:date")));
    const desc = tag(it, "description") || tag(it, "summary") || tag(it, "content");
    const img = attr(it, "media:content", "url") || attr(it, "media:thumbnail", "url") || attr(it, "enclosure", "url") || (clean(desc) && (desc.replace(/&lt;/g, "<").replace(/&quot;/g, '"').match(/<img[^>]+src="([^"]+)"/) || [])[1]) || "";
    const sum = src === "Google News" ? "" : clean(desc).slice(0, 240); // Google's description just repeats the title
    return {h, u, src:s, t, sum, img:/^https:\/\//.test(img) ? img : "", cat};
  }).filter(x => x.h && /^https?:\/\//.test(x.u) && x.t);
}

// Trader posts from Stocktwits' public streams: what's trending plus the most-watched tickers.
// Crypto-only posts (symbols ending in .X) are dropped; this is a stock site.
const TWITS = ["trending", "symbol/SPY", "symbol/QQQ", "symbol/NVDA", "symbol/TSLA", "symbol/AAPL", "symbol/AMD"];
export function twits(j){
  return (j.messages || []).map(m => {
    const syms = (m.symbols || []).map(s => s.symbol).filter(s => !s.endsWith(".X"));
    return {h:String(m.body || "").replace(/\s+/g, " ").trim().slice(0, 280), u:`https://stocktwits.com/${m.user?.username}/message/${m.id}`,
      src:"Stocktwits", who:m.user?.username || "", av:/^https:\/\//.test(m.user?.avatar_url || "") ? m.user.avatar_url : "",
      t:Date.parse(m.created_at), sum:"", img:"", cat:"social", syms:syms.slice(0, 5), sent:m.entities?.sentiment?.basic || ""};
  }).filter(x => x.h && x.who && x.t && x.syms.length);
}
async function readTwits(path){
  try {
    const r = await fetch(`https://api.stocktwits.com/api/2/streams/${path}.json`, {headers:{"user-agent":"Mozilla/5.0 (WhaleSonar news collector)"}, signal:AbortSignal.timeout(7000)});
    if (!r.ok) throw new Error("HTTP "+r.status);
    return twits(await r.json());
  } catch (e) { console.log("skipped Stocktwits", path, e.message); return []; }
}

async function read([src, url, cat]){
  try {
    const r = await fetch(url, {headers:{"user-agent":"Mozilla/5.0 (WhaleSonar news collector)"}, signal:AbortSignal.timeout(7000)});
    if (!r.ok) throw new Error("HTTP "+r.status);
    return parse(await r.text(), src, cat);
  } catch (e) { console.log("skipped", src, url.slice(0, 80), e.message); return []; }
}

// Fetches every feed in parallel and returns {at, items}: up to 800 articles and 150 posts, newest first.
// Used by the GitHub Action below and by api/news.js on Vercel.
export async function collect(){
  const all = (await Promise.all([...FEEDS.map(read), ...TWITS.map(readTwits)])).flat();
  const seen = new Set(), items = [];
  for (const x of all.sort((a, b) => b.t - a.t)){
    const k = x.h.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(k) || Date.now() - x.t > 2*864e5 || x.t > Date.now() + 36e5) continue;
    seen.add(k); items.push(x);
  }
  // Cap the posts so the chatter doesn't crowd out the news.
  const posts = items.filter(x => x.cat === "social").slice(0, 150), news = items.filter(x => x.cat !== "social").slice(0, 800);
  return {at:Date.now(), items:[...news, ...posts].sort((a, b) => b.t - a.t)};
}

if (import.meta.url === `file://${process.argv[1]}`){
  const data = await collect();
  mkdirSync("out", {recursive:true});
  writeFileSync("out/news.json", JSON.stringify(data));
  console.log(data.items.length, "stories from", new Set(data.items.map(x => x.src)).size, "outlets");
}
