const express = require('express');
const fetch = require('node-fetch');
const app = express();
app.use(express.json());

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;

const TG_API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

// MEMORIA SIMPLE
let memoria = {};
let personalidades = {};

async function tgSend(chatId, text) {
  return fetch(`${TG_API}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  }).then(r => r.json());
}
async function tgVideo(chatId, url, caption) {
  return fetch(`${TG_API}/sendVideo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, video: url, caption: caption || '' })
  }).then(r => r.json());
}

// DESCARGAR VIDEO CON RESPALDO - CORREGIDO
async function descargarVideo(chatId, enlace) {
  if (!RAPIDAPI_KEY) { await tgSend(chatId, 'Falta RAPIDAPI_KEY en Render'); return; }
  await tgSend(chatId, 'Oído, bajando con mis orejas...');
  
  let urlLimpia = enlace.split('?')[0].split(' ')[0].trim();
  if (urlLimpia.includes('instagram.com') && !urlLimpia.endsWith('/')) urlLimpia += '/';
  console.log('Bajando:', urlLimpia);

  // INTENTO 1
  try {
    const host1 = 'social-download-all-in-one.p.rapidapi.com';
    const res1 = await fetch('https://' + host1 + '/v1/social/autolink', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rapidapi-key': RAPIDAPI_KEY.trim(), 'x-rapidapi-host': host1 },
      body: JSON.stringify({ url: urlLimpia })
    });
    const data1 = JSON.parse(await res1.text());
    let url1 = null;
    if (data1.medias?.length) url1 = (data1.medias.find(m => m.type === 'video') || data1.medias[0])?.url;
    else if (data1.data) url1 = data1.data.videoUrl || data1.data.url;
    if (url1) {
      const envio = await tgVideo(chatId, url1, 'Listo, sin marca 🐰');
      if (envio.ok) return;
    }
    console.log('Intento 1 fallo, voy al 2');
  } catch(e) { console.log('Fallo 1:', e.message); }

  // INTENTO 2 - Respaldo
  try {
    const res2 = await fetch('https://api.nexoracle.com/api/download?url=' + encodeURIComponent(urlLimpia));
    const data2 = await res2.json();
    let url2 = data2?.result?.url || data2?.url || data2?.downloadUrl;
    if (url2) {
      const envio2 = await tgVideo(chatId, url2, 'Listo, con respaldo 🐰');
      if (envio2.ok) return;
    }
  } catch(e) { console.log('Fallo 2:', e.message); }

  await tgSend(chatId, 'Ese link está privado o Instagram/Facebook lo bloqueó. Prueba copiando con "Copiar enlace" directo del video.');
}

// CHAT CON IA
async function chatIA(chatId, texto) {
  if (!OPENAI_KEY) { await tgSend(chatId, 'Falta OPENAI key'); return; }
  const historial = memoria[chatId] || [];
  historial.push({ role: 'user', content: texto });
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'system', content: 'Eres Orejas, un bot colombiano, amigable, con orejas de conejo, hablas como parcero.' }, ...historial.slice(-10)] })
    });
    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content || 'No te entendí';
    historial.push({ role: 'assistant', content: reply });
    memoria[chatId] = historial;
    await tgSend(chatId, reply);
  } catch(e) { await tgSend(chatId, 'Error IA: ' + e.message); }
}

// WEBHOOK TELEGRAM
app.post('/webhook/telegram', async (req, res) => {
  res.sendStatus(200);
  const msg = req.body.message;
  if (!msg || !msg.text) return;
  const chatId = msg.chat.id;
  const texto = msg.text.trim();
  if (texto.includes('http')) {
    await descargarVideo(chatId, texto);
  } else {
    await chatIA(chatId, texto);
  }
});

// WEBHOOK WHATSAPP
app.get('/webhook', (req, res) => {
  if (req.query['hub.verify_token'] === 'orejas_123') res.send(req.query['hub.challenge']);
  else res.sendStatus(403);
});
app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try {
    const entry = req.body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!entry) return;
    const from = entry.from;
    const texto = entry.text?.body || '';
    if (!texto) return;
    // Responder en WhatsApp con misma IA
    const historial = memoria[from] || [];
    historial.push({ role: 'user', content: texto });
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'system', content: 'Eres Orejas en WhatsApp.' }, ...historial.slice(-10)] })
    });
    const d = await r.json();
    const reply = d.choices?.[0]?.message?.content || 'Oído';
    historial.push({ role: 'assistant', content: reply });
    memoria[from] = historial;
    await fetch(`https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: from, text: { body: reply } })
    });
  } catch(e) { console.log(e); }
});

app.get('/', (req, res) => res.send('Orejas vivo 🐰'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Orejas en puerto ' + PORT));
