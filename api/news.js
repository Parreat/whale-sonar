// Vercel serverless function: the live news feed. Vercel's edge cache serves the same copy to everyone for
// 60 seconds, so the feeds are fetched at most about once a minute however many people have the site open.
import {collect} from "../scripts/collect-news.mjs";

export default async function handler(req, res){
  const data = await collect();
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600");
  res.status(200).json(data);
}
