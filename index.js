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

// MEMORIA DE OREJAS 🧠
const memoria = new Map(); // chatId -> [{rol, texto}]

function guardarMemoria(chatId, rol, texto) {
  if (!memoria.has(chatId)) memoria.set(chatId, []);
  const historial = memoria.get(chatId);
  historial.push({ rol, texto });
  // que recuerde los últimos 20 mensajes
  if (historial.length > 20) historial.shift();
}

function recordar(chatId) {
  return memoria.get(chatId) || [];
}

app.post('/webhook', (req, res) => {
  bot.processUpdate(req.body);
  res.sendStatus(200);
});

app.get('/', (req, res) => {
  res.send('Orejas vivo mmgvooo con memoria');
});

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  const textLower = text.toLowerCase();

  console.log('Mensaje de', chatId, ':', text);

  // Guardar lo que dice el usuario
  if (text) guardarMemoria(chatId, 'usuario', text);

  const historial = recordar(chatId);

  if (textLower.includes('/start') || textLower.includes('hola')) {
    const yaHablamos = historial.length > 2;
    if (yaHablamos) {
      return bot.sendMessage(chatId, `¡Qué más! Volviste. Claro que me acuerdo de vos.\n\nHemos hablado ${historial.length} veces. ¿Seguimos donde íbamos?`);
    }
    return bot.sendMessage(chatId, `¡Qué más pues! Soy Orejas 🐘\n\nYa estoy vivo y con memoria. Todo lo que me digas hoy lo voy a recordar.\n\nDime algo para guardarlo.`);
  }

  if (textLower.includes('que te dije') || textLower.includes('te acuerdas') || textLower.includes('recuerdas')) {
    if (historial.length <= 1) return bot.sendMessage(chatId, `Aún no me has dicho mucho, mijo.`);
    const resumen = historial.slice(-5).map(h => `- ${h.rol}: ${h.texto}`).join('\n');
    return bot.sendMessage(chatId, `Claro que me acuerdo, esto es lo último que hablamos:\n\n${resumen}`);
  }

  if (msg.voice || msg.audio) {
    guardarMemoria(chatId, 'orejas', 'escuché nota de voz');
    return bot.sendMessage(chatId, `Ya te escuché la nota de voz y la guardé en memoria. ¿Qué era? Cuéntame por texto también para no olvidarlo.`);
  }

  if (msg.photo) {
    guardarMemoria(chatId, 'orejas', 'vio una foto');
    return bot.sendMessage(chatId, `Ya vi la foto y la guardé. La recuerdo, ¿qué hacemos con ella?`);
  }

  // Respuesta con memoria
  const respuesta = `Ya te entendí: "${text}"\n\nLo guardé. Ya llevamos ${historial.length} mensajes. Si me preguntas "¿qué te dije?" te lo repito todo.`;
  guardarMemoria(chatId, 'orejas', respuesta);
  return bot.sendMessage(chatId, respuesta);
});

app.listen(PORT, () => {
  console.log(`Orejas vivo con memoria en puerto ${PORT}`);
});
