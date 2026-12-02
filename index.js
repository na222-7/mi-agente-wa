const express = require('express');
const bodyParser = require('body-parser');
const TelegramBot = require('node-telegram-bot-api');

const TOKEN = '9072338741:AAFqXhnTsEteGY7xaeERNNpnGU0cO9RN3z8';
const URL = 'https://whatsapp-ai-agent-nyhi.onrender.com';
const KEY = process.env.GEMINI_API_KEY;
const PORT = process.env.PORT || 10000;

const app = express();
app.use(bodyParser.json());
const bot = new TelegramBot(TOKEN);
bot.setWebHook(`${URL}/webhook`);
const memoria = new Map();

function getHistorial(chatId) {
  if (!memoria.has(chatId)) memoria.set(chatId, []);
  return memoria.get(chatId);
}

app.post('/webhook', (req, res) => { bot.processUpdate(req.body); res.sendStatus(200); });
app.get('/', (req, res) => res.send('Orejas vivo'));

async function preguntarAI(chatId, textoUsuario) {
  const historial = getHistorial(chatId);
  historial.push({ role: "user", parts: [{ text: textoUsuario }] });
  if (historial.length > 20) historial.shift();
  try {
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        system_instruction: { parts: [{ text: "Eres Orejas, un pana venezolano, jodedor, amigable, hablas con slang: chamo, pana, verga, arrecho. Respuestas cortas como WhatsApp, maximo 2 lineas." }] }, 
        contents: historial 
      })
    });
    const data = await resp.json();
    console.log("GEMINI DICE:", JSON.stringify(data));
    if (!data.candidates || !data.candidates[0]) {
      console.log("ERROR COMPLETO:", JSON.stringify(data));
      return "Verga pana, Gemini me dio error, revisa la key.";
    }
    const respuesta = data.candidates[0].content.parts[0].text;
    historial.push({ role: "model", parts: [{ text: respuesta }] });
    return respuesta;
  } catch (e) { console.log(e); return "Verga chamo, se me fue el internet mmgv@@@@ Ya parece Venezuela de pana ."; }
}

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  if (!text) return;
  const respuesta = await preguntarAI(chatId, text);
  bot.sendMessage(chatId, respuesta);
});

app.listen(PORT, () => console.log(`Orejasx100pre en ${PORT}`));
