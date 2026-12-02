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

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  if (!text) return;

  const historial = getHistorial(chatId);
  historial.push({ role: "user", content: text });
  if (historial.length > 20) historial.shift();

  // ESTOS 3 SON GRATIS Y ESTAN VIVOS HOY
  const modelos = [
    "deepseek/deepseek-chat-v3-0324:free",
    "qwen/qwen3-235b-a22b:free",
    "meta-llama/llama-3.1-8b-instruct:free"
  ];

  for (const modelo of modelos) {
    try {
      const resp = await fetch(`https://openrouter.ai/api/v1/chat/completions`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${KEY}`, 
          'Content-Type': 'application/json',
          'HTTP-Referer': URL
        },
        body: JSON.stringify({
          model: modelo,
          messages: [
            { role: "system", content: "Eres Orejas, un pana venezolano, jodedor, hablas con slang: chamo, pana, verga, arrecho. Respuestas cortas como WhatsApp, maximo 2 lineas." },
            ...historial
          ]
        })
      });
      const data = await resp.json();
      console.log(`MODELO ${modelo} DICE:`, JSON.stringify(data));
      if (data.choices && data.choices[0]) {
        const respuesta = data.choices[0].message.content;
        historial.push({ role: "assistant", content: respuesta });
        return bot.sendMessage(chatId, respuesta);
      }
    } catch (e) { console.log("Fallo modelo", modelo, e); }
  }
  bot.sendMessage(chatId, "Verga chamo, los 3 modelos gratis estan colapsados, dale en 1 min.");
});

app.listen(PORT, () => console.log(`Orejas pro en ${PORT}`));
