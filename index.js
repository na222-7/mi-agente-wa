const express = require('express');
const bodyParser = require('body-parser');
const TelegramBot = require('node-telegram-bot-api');

const TOKEN = '9072338741:AAFqXhnTsEteGY7xaeERNNpnGU0cO9RN3z8';
const URL = 'https://whatsapp-ai-agent-nyhi.onrender.com';
const KEY = process.env.OPENROUTER_KEY;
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
  historial.push({ role: "user", content: textoUsuario });
  if (historial.length > 20) historial.shift();
  const mensajes = [
    { role: "system", content: "Eres Orejas, un pana venezolano, jodedor, amigable, hablas con slang venezolano: chamo, pana, verga, arrecho, fino. Respuestas cortas como WhatsApp." },
    ...historial
  ];
  try {
    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${KEY}` },
      body: JSON.stringify({ model: 'meta-llama/llama-3.3-70b-instruct:free', messages: mensajes, max_tokens: 200 })
    });
    const data = await resp.json();
    console.log("OPENROUTER DICE:", JSON.stringify(data));
    if (!data.choices || !data.choices[0]) {
      return "Verga pana, la llave no sirve. Revisa OPENROUTER_KEY en Render.";
    }
    const respuesta = data.choices[0].message.content;
    historial.push({ role: "assistant", content: respuesta });
    return respuesta;
  } catch (e) { console.log(e); return "Verga chamo, se me fue el internet, repiteme."; }
}

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  if (!text) return;
  const respuesta = await preguntarAI(chatId, text);
  bot.sendMessage(chatId, respuesta);
});
app.listen(PORT, () => console.log(`Orejas pro en ${PORT}`));
