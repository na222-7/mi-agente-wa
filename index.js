const express = require('express');
const bodyParser = require('body-parser');
const TelegramBot = require('node-telegram-bot-api');

const TOKEN = '9072338741:AAFqXhnTsEteGY7xaeERNNpnGU0cO9RN3z8';
const URL = 'https://whatsapp-ai-agent-nyhi.onrender.com';
const PORT = process.env.PORT || 10000;

const app = express();
app.use(bodyParser.json());
const bot = new TelegramBot(TOKEN);
bot.setWebHook(`${URL}/webhook`);

app.post('/webhook', (req, res) => { bot.processUpdate(req.body); res.sendStatus(200); });
app.get('/', (req, res) => res.send('Orejas vivo - sin key'));

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  if (!text) return;
  try {
    const prompt = encodeURIComponent(`Eres Orejas, un pana venezolano, jodedor, hablas con slang chamo, pana, verga, arrecho. Responde corto como WhatsApp, max 2 lineas. Usuario dice: ${text}`);
    const resp = await fetch(`https://text.pollinations.ai/${prompt}?model=openai`);
    const respuesta = await resp.text();
    console.log("POLLINATIONS DICE:", respuesta);
    bot.sendMessage(chatId, respuesta || "Verga chamo, me quedé pegado.");
  } catch (e) { 
    console.log(e); 
    bot.sendMessage(chatId, "Verga chamo, se me fue el internet."); 
  }
});

app.listen(PORT, () => console.log(`Orejas pro en ${PORT}`));
