import { GoogleGenAI } from '@google/genai';
import express from 'express';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;

async function enviarMensajeTelegram(chatId, texto) {
  const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: texto })
  });
  const data = await res.json();
  if (!data.ok) {
    console.error('Error enviando a Telegram:', data);
  }
}

app.get('/', (req, res) => {
  res.send('Orejas base activo.');
});

app.post('/telegram', async (req, res) => {
  console.log('Webhook /telegram recibido:', JSON.stringify(req.body));
  res.sendStatus(200);

  try {
    const msg = req.body?.message;
    if (!msg?.chat?.id || !msg?.text) return;

    const chatId = msg.chat.id;
    const texto = msg.text.trim();

    const respuestaAI = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite' ,
      contents: texto,
      config: {
        systemInstruction:
          'Eres Orejas, un amigo cercano y directo con tono coloquial venezolano (del Zulia). Responde de forma breve y natural.'
      }
    });

    const textoRespuesta = respuestaAI.text || 'Te escuché, pero se me fue la onda.';
    await enviarMensajeTelegram(chatId, textoRespuesta);
  } catch (err) {
    console.error('Error procesando mensaje de Telegram:', err);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor Orejas base escuchando en el puerto ' + PORT);
});
