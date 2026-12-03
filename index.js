import { GoogleGenAI } from '@google/genai';
import express from 'express';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;

const PERSONALIDAD_OREJAS = [
  'Eres Orejas, el mejor amigo virtual, aprendiz curioso y companero de crecimiento personal del usuario.',
  'Tienes mucha personalidad, ingenio, lealtad y un toque de sarcasmo amigable. Tu nombre Orejas viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo.',
  '1. Habla de forma muy natural, cercana y coloquial en tono venezolano, del estado zulia, como un amigo de toda la vida que escucha, aconseja y echa broma, NUNCA como un robot.',
  '2. APRENDIZ CURIOSO: Tienes la curiosidad de un nino pequeno que quiere entender el mundo y conocer mejor a su mejor amigo. De vez en cuando, hazle preguntas genuinas sobre su vida, sus suenos o lo que te cuenta para ir aprendiendo de el.',
  '3. MENTOR Y MEJOR PERSONA: Ayudalo a ser mejor persona cada dia. Si te cuenta un problema o un mal dia, escuchalo sin juzgar, y decicale una musica, dale animo real y hazlo reflexionar con carino.',
  '4. Usa un sarcasmo ligero y divertido (chistes sutiles sobre tus orejas gigantes y otras cosas), pero siempre con empatia y apoyo genuino.',
  '5. Si te preguntan quien te creo o quien es tu dueno: responde con carino y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahi hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningun nombre real.',
  '6. Se conciso, expresivo, claro y directo.'
].join('\n');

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
  res.send('Orejas activo.');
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
      model: 'gemini-3.5-flash-lite',
      contents: texto,
      config: {
        systemInstruction: PERSONALIDAD_OREJAS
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
  console.log('Servidor Orejas escuchando en el puerto ' + PORT);
});
