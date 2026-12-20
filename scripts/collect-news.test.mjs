import {test} from "node:test";
import assert from "node:assert/strict";
import {parse, twits} from "./collect-news.mjs";

test("turns Stocktwits posts into feed items and drops crypto-only posts", () => {
  const msg = (id, syms) => ({id, body:"  $NVDA  breaking out ", created_at:"2026-12-19T15:00:00Z", user:{username:"trader1", avatar_url:"https://a.example/x.png"},
    symbols:syms.map(symbol => ({symbol})), entities:{sentiment:{basic:"Bullish"}}});
  const a = twits({messages:[msg(1, ["NVDA", "BTC.X"]), msg(2, ["BTC.X"])]});
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].syms, ["NVDA"]);
  assert.equal(a[0].h, "$NVDA breaking out");
  assert.equal(a[0].u, "https://stocktwits.com/trader1/message/1");
  assert.equal(a[0].sent, "Bullish");
});

test("reads RSS items, credits Google News outlets and keeps https images", () => {
  const xml = `<rss><channel>
    <item><title><![CDATA[Nvidia beats &amp; raises]]></title><link>https://example.com/a</link>
      <pubDate>Fri, 19 Dec 2026 15:00:00 GMT</pubDate><description>&lt;p&gt;Strong quarter&lt;/p&gt;</description>
      <media:content url="https://img.example.com/a.jpg" medium="image"/></item>
    <item><title>Fed holds rates - Reuters</title><link>https://news.google.com/x</link><pubDate>Fri, 19 Dec 2026 14:00:00 GMT</pubDate></item>
    <item><title>No link</title><pubDate>Fri, 19 Dec 2026 14:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const a = parse(xml, "CNBC", "general");
  assert.equal(a.length, 2);
  assert.equal(a[0].h, "Nvidia beats & raises");
  assert.equal(a[0].img, "https://img.example.com/a.jpg");
  assert.equal(a[0].sum, "Strong quarter");
  const g = parse(xml, "Google News", "forex");
  assert.equal(g[1].h, "Fed holds rates");
  assert.equal(g[1].src, "Reuters");
});
