import {performance} from 'node:perf_hooks';
import {readFile} from 'node:fs/promises';
import {providerMode,transcribe} from './index.mjs';

if (providerMode() !== 'LIVE_MODE') throw new Error('The STT benchmark requires APP_MODE=live and GROQ_API_KEY. It calls the paid Groq service.');
const repetitions = Number(process.argv[2] ?? 10);
if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 100) throw new Error('Choose 1–100 repetitions.');
const recording = await readFile(new URL('./fixtures/lunch.wav',import.meta.url));
const times = [];
for (let n = 0; n < repetitions; n++) {
  const start = performance.now();
  const text = await transcribe(recording,'audio/wav');
  if (!text) throw new Error('Groq returned an empty transcript.');
  times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
const percentile = p => Math.round(times[Math.ceil(times.length*p)-1]);
console.log(JSON.stringify({provider:'Groq',clip:'lunch.wav',audioDurationMs:4085,samples:times.length,
  p50Ms:percentile(.5),p95Ms:percentile(.95),targetMs:500},null,2));
