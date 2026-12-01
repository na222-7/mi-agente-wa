import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'mi_agente_secreto_123';
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const ARCHIVO_DE_MEMORIA = './memoria.json';

function cargarMemoria() {
  if (!fs.existsSync(ARCHIVO_DE_MEMORIA)) return {};
  try {
    return JSON.parse(fs.readFileSync(ARCHIVO_DE_MEMORIA, 'utf-8'));
  } catch {
    return {};
  }
}

function guardarMemoria(datos) {
  fs.writeFileSync(ARCHIVO_DE_MEMORIA, JSON.stringify(datos, null, 2));
}

async function preguntarGemini(usuarioId, texto) {
  const memoria = cargarMemoria();
  const historial = memoria[usuarioId] || [];
  historial.push({ role: 'user', parts: [{ text: texto }] });

  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: historial,
    config: {
      systemInstruction: 'Eres un asistente virtual útil, amable y conciso.'
    }
  });

  const respuestaIA = response.text || 'Lo siento, no pude procesar tu mensaje.';
  historial.push({ role: 'model', parts: [{ text: respuestaIA }] });
  memoria[usuarioId] = historial.slice(-20);
  guardarMemoria(memoria);
  return respuestaIA;
}

app.get('/', (req, res) => {
  res.send('Agente IA Activo (Telegram y WhatsApp)');
});

// --- WEBHOOK DE TELEGRAM ---
app.post('/telegram', async (req, res) => {
  res.sendStatus(200);
  try {
    const message = req.body.message;
    if (!message || !message.text) return;

    const chatId = message.chat.id;
    const texto = message.text;
    console.log(`[Telegram] ${chatId}: ${texto}`);

    const respuestaIA = await preguntarGemini(`tg_${chatId}`, texto);

    const urlTelegram = 'https://telegram.org' + TELEGRAM_TOKEN + '/sendMessage';
    await fetch(urlTelegram, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: respuestaIA
      })
    });
  } catch (error) {
    console.error('Error en Telegram:', error);
  }
});

// --- WEBHOOK DE WHATSAPP (META) ---
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try {
    const entry = req.body.entry?.at(0);
    const changes = entry?.changes?.at(0);
    const value = changes?.value;
    const message = value?.messages?.at(0);

    if (!message || message.type !== 'text') return;

    const from = message.from;
    const texto = message.text.body;
    const respuestaIA = await preguntarGemini(`wa_${from}`, texto);

    const urlMeta = 'https://facebook.com' + PHONE_NUMBER_ID + '/messages';
    await fetch(urlMeta, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + WHATSAPP_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: from,
        text: { body: respuestaIA }
      })
    });
  } catch (error) {
    console.error('Error en WhatsApp:', error);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor escuchando en puerto ${PORT}`);
});
