const express = require('express');
const fetch = require('node-fetch');
const app = express();
app.use(express.json());

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEMINI_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;

const TG_API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

let memoria = {};

async function tgSend(chatId, text) {
  return fetch(`${TG_API}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  }).then(r => r.json());
}

async function tgVideo(chatId, url, caption) {
  return fetch(`${TG_API}/sendVideo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, video: url, caption: caption })
  }).then(r => r.json());
}

async function descargarVideo(chatId, enlace) {
  if (!RAPIDAPI_KEY) { await tgSend(chatId, 'Falta RAPIDAPI_KEY en Render'); return; }
  await tgSend(chatId, 'Oido, bajando...');

  let urlLimpia = enlace.split('?')[0].split(' ')[0].trim();
  if ((urlLimpia.includes('instagram.com') || urlLimpia.includes('facebook.com')) && urlLimpia.endsWith('/')) urlLimpia = urlLimpia.slice(0, -1);

  try {
    const res = await fetch('https://social-download-all-in-one.p.rapidapi.com/v1/social/autolink', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-rapidapi-key': RAPIDAPI_KEY },
      body: JSON.stringify({ url: urlLimpia })
    });
    const data = await res.json();
    let url1 = data?.medias?.[0]?.url || data?.url || data?.data?.videoUrl || data?.data?.url;
    if (url1) {
      await tgVideo(chatId, url1, 'Listo, sin marca');
      return;
    }
  } catch(e) { console.log('Fallo 1:', e.message); }
  try {
    const res2 = await fetch(`https://api.nexoracle.com/api/download?url=${encodeURIComponent(urlLimpia)}`);
    const data2 = await res2.json();
    let url2 = data2?.result?.url || data2?.url || data2?.downloadUrl;
    if (url2) { await tgVideo(chatId, url2, 'Listo, con respaldo'); return; }
  } catch(e) { console.log('Fallo 2:', e.message); }
  await tgSend(chatId, 'Ese link esta privado de Instagram/Facebook lo baje mal');
}

async function chatIA(chatId, texto) {
  if (!GEMINI_KEY) { await tgSend(chatId, 'Falta GEMINI key en Render'); return; }
  const historial = memoria[chatId] || [];
  historial.push({ role: 'user', parts: [{ text: texto }] });

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: historial,
        generationConfig: { temperature: 0.7 }
      })
    });
    const data = await res.json();
    let reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'No te entendi, repiteme';
    memoria[chatId] = historial;
    await tgSend(chatId, reply);
  } catch(e) { await tgSend(chatId, 'Error IA: ' + e.message); }
}

app.post('/webhook', async (req, res) => {
  try {
    const msg = req.body.message;
    if (!msg || !msg.text) return res.sendStatus(200);
    const chatId = msg.chat.id;
    const texto = msg.text;
    if (texto.includes('http')) {
      await descargarVideo(chatId, texto);
    } else {
      await chatIA(chatId, texto);
    }
  } catch(e) { console.log(e); }
  res.sendStatus(200);
});

app.get('/', (req, res) => res.send('Orejas vivo mmgvooo 🤪🐰'));
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('vivo en ' + PORT));
