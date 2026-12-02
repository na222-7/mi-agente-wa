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
app.get('/', (req, res) => res.send('Orejas vivo - OpenRouter'));

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  if (!text) return;

  const historial = getHistorial(chatId);
  historial.push({ role: "user", content: text });
  if (historial.length > 20) historial.shift();

  try {
    const resp = await fetch(`https://openrouter.ai/api/v1/chat/completions`, {
      method: 'POST',
      headers: { 
        'Authorization': `Bearer ${KEY}`, 
        'Content-Type': 'application/json',
        'HTTP-Referer': URL,
        'X-Title': 'Orejas Bot'
      },
      body: JSON.stringify({
        model: "meta-llama/llama-3.3-70b-instruct:free",
        messages: [
          { role: "system", content: "Eres Orejas, un pana venezolano, jodedor, amigable, hablas con slang: chamo, pana, verga, arrecho. Respuestas cortas como WhatsApp, maximo 2 lineas." },
          ...historial
        ]
      })
    });
    const data = await resp.json();
    console.log("OPENROUTER DICE:", JSON.stringify(data));
    
    if (!data.choices || !data.choices[0]) {
      return bot.sendMessage(chatId, "Verga pana, OpenRouter me dio error, revisa la key.");
    }
    const respuesta = data.choices[0].message.content;
    historial.push({ role: "assistant", content: respuesta });
    bot.sendMessage(chatId, respuesta);
  } catch (e) { 
    console.log(e); 
    bot.sendMessage(chatId, "Verga chamo, se me fue el internet."); 
  }
});

app.listen(PORT, () => console.log(`Orejas pro en ${PORT}`));
