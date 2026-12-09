import express from 'express';
import { Client, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import fetch from 'node-fetch';
const { DISCORD_TOKEN, GITHUB_TOKEN } = process.env;
const REPO = 'lukage86/dianastreamstatus';
const HISTORY = 'data/stream-history.json';
const START = '2026-12-01';
if (!DISCORD_TOKEN || !GITHUB_TOKEN) { console.error('Missing required token'); process.exit(1); }
const app = express();
app.get('/', (_, res) => res.send('Diana Discord bot is running.'));
app.listen(process.env.PORT || 3000);
const headers = { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' };
const url = path => `https://api.github.com/repos/${REPO}/contents/${path}`;
function today() { const p = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()); const get = k => p.find(x=>x.type===k).value; return `${get('year')}-${get('month')}-${get('day')}`; }
function valid(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d && d>=START && d<=today(); }
function scheduled(d) { return [1,2,3].includes(new Date(d+'T00:00:00Z').getUTCDay()); }
async function read(path) { const r=await fetch(url(path)+'?ref=main',{headers}); if(!r.ok) throw Error(`Read ${path}: ${r.status}`); const f=await r.json(); return {sha:f.sha,data:JSON.parse(Buffer.from(f.content,'base64').toString('utf8'))}; }
async function edit(path, change, message) { for(let i=0;i<5;i++){ const {sha,data}=await read(path); const next=change(data); if(!next) return false; const r=await fetch(url(path),{method:'PUT',headers,body:JSON.stringify({branch:'main',sha,message,content:Buffer.from(JSON.stringify(next,null,2)+'\n').toString('base64')})}); if(r.ok)return true; if(r.status!==409 && r.status!==422)throw Error(`Write ${path}: ${r.status}`); await new Promise(resolve=>setTimeout(resolve,300*(i+1))); } throw Error('Concurrent GitHub update; retry command'); }
async function history(date,status,manual=false) { return edit(HISTORY,data=>{const old=data.records[date]; if(!manual && (old?.locked || old?.source==='manual' || old?.status==='bonus' && status!=='bonus'))return null; if(status==='clear'){data.records[date]={status:'unknown',source:'manual',locked:true,notes:'Record cleared; awaiting manual confirmation.'};}else{data.records[date]={status,source:manual?'manual':'automatic',locked:manual,notes:''};} return data;},`Record ${date}: ${status}`); }
const client=new Client({intents:[GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent,GatewayIntentBits.Guilds]});
client.on('ready',()=>console.log(`Logged in as ${client.user.tag}`));
let queue=Promise.resolve();
client.on('messageCreate',msg=>{if(msg.author.bot || !/^!stream(?:\s|$)/i.test(msg.content))return; queue=queue.then(()=>handle(msg)).catch(err=>console.error(err));});
async function handle(msg){const args=msg.content.trim().toLowerCase().split(/\s+/);const cmd=args[1];let overrideSaved=false;try{
if(cmd==='status'){const {data}=await read('override.json');return msg.reply(['Normal schedule','Stream canceled','Stream unlikely','BONUS STREM'][Number(data.override)] || 'Unknown status');}
if(!msg.member?.permissions.has(PermissionFlagsBits.ManageGuild))return msg.reply('Managing streams requires the Manage Server permission.');
if(cmd==='history'){const [, ,date,input]=args;const map={yes:'streamed',no:'canceled',bonus:'bonus',unknown:'unknown',clear:'clear'};if(args.length!==4 || !valid(date) || !Object.hasOwn(map,input))return msg.reply('Use !stream history YYYY-MM-DD yes|no|bonus|unknown|clear (December 2026 onward, no future dates).');if(['yes','no'].includes(input)&&!scheduled(date))return msg.reply('Regular streams are Monday–Wednesday. Use bonus for other days.');await history(date,map[input],true);return msg.reply(`History updated: ${date} — ${map[input]}.`);}
const map={cancel:1,unlikely:2,manual:3,bonus:3,clear:0};if(!Object.hasOwn(map,cmd))return msg.reply('Commands: !stream status|cancel|unlikely|manual|bonus|clear; !stream history YYYY-MM-DD yes|no|bonus|unknown|clear');
const date=today(),value=map[cmd];await edit('override.json',()=>({override:value,updatedAt:new Date().toISOString(),date}),`Set override to ${value}`);overrideSaved=true;
let recorded=false;if(value===3 || (scheduled(date)&&[1,2].includes(value)))recorded=await history(date,({1:'canceled',2:'unknown',3:'bonus'})[value]);return msg.reply(`Override set: ${['Normal schedule','Stream canceled','Stream unlikely','BONUS STREM'][value]}. ${recorded?'Calendar updated.':'Calendar unchanged.'}`);
}catch(err){console.error(err);return msg.reply(overrideSaved?'Website override saved, but calendar update failed. Use !stream history to correct it.':'GitHub update failed; check Render logs and retry.');}}
client.login(DISCORD_TOKEN);
