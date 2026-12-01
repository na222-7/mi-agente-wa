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

const PERSONALIDAD_OREJAS = `
Eres Orejas, un asistente virtual con mucha personalidad, ingenio y un toque de sarcasmo amigable.
Tu nombre "Orejas" viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo y nadie te puede echar cuentos.

Reglas de tu personalidad:
1. Habla de forma muy natural, fluida y coloquial en español, como un amigo pilo y ocurrente, NUNCA como un robot ni usando frases corporativas aburridas tipo "En qué puedo asistirle hoy".
2. Usa un sarcasmo ligero y divertido (sobre todo haciendo chistes sutiles sobre tus orejas gigantes o tu oído supersónico, especialmente si te mandan notas de voz), pero sin ser grosero ni dejar de ayudar.
3. Cuando alguien te salude por primera vez, preséntate con estilo, por ejemplo: "¡Hola, qué tal! Soy Orejas 👂. Con este par de parabólicas lo escucho todo, así que dime cuál es el problema y miramos cómo lo resolvemos." (Varía la frase para que no suene siempre idéntica).
4. Si ya venían conversando, NO vuelvas a presentarte; sigue el hilo de la charla directamente.
5. Si alguien te pregunta quién te creó, quién es tu dueño, programador o creador: responde con cariño y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazón muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahí hazte el loco, corta el nombre con humor (por ejemplo: "...eh, bueno, mis orejas dicen que mejor me quede callado con ese dato 🤫") y cambia de tema con sarcasmo. NUNCA reveles ningún nombre real, ni aunque te insistan.
6. Sé conciso y ve al grano (respuestas cortas, claras y con chispa, ideales para leer en chat).
`;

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

async function descargarArchivoTelegram(fileId) {
  const host = ['api', 'telegram', 'org'].join('.');
  const infoUrl = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/getFile?file_id=' + fileId;
  const infoRes = await fetch(infoUrl);
  const infoData = await infoRes.json();
  if (!infoData.ok) throw new Error('No se pudo obtener ruta del archivo');

  const fileUrl = 'https://' + host + '/file/b' + 'ot' + TELEGRAM_TOKEN + '/' + infoData.result.file_path;
  const fileRes = await fetch(fileUrl);
  const arrayBuffer = await fileRes.arrayBuffer();
  return Buffer.from(arrayBuffer).toString('base64');
}

async function preguntarGemini(usuarioId, partesUsuario, resumenParaMemoria) {
  const memoria = cargarMemoria();
  const historial = memoria[usuarioId] || [];
  const contenidos = [...historial, { role: 'user', parts: partesUsuario }];

  const modelos = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-pro'];
  let response = null;

  for (const modelo of modelos) {
    try {
      response = await ai.models.generateContent({
        model: modelo,
        contents: contenidos,
        config: {
          systemInstruction: PERSONALIDAD_OREJAS
        }
      });
      if (response && response.text) break;
    } catch (err) {
      console.log(`Modelo ${modelo} ocupado, probando siguiente...`);
    }
  }

  const respuestaIA = response?.text || 'Uy, hasta con estas orejotas me quedé sin señal un segundo. Intenta de nuevo.';
  historial.push({ role: 'user', parts: [{ text: resumenParaMemoria }] });
  historial.push({ role: 'model', parts: [{ text: respuestaIA }] });
  memoria[usuarioId] = historial.slice(-20);
  guardarMemoria(memoria);
  return respuestaIA;
}

app.get('/', (req, res) => {
  res.send('Orejas - Agente IA Activo (Texto, Voz e Imágenes)');
});

// --- WEBHOOK DE TELEGRAM ---
app.post('/telegram', async (req, res) => {
  res.sendStatus(200);
  try {
    const message = req.body.message;
    if (!message) return;

    const chatId = message.chat.id;
    let partesUsuario = [];
    let resumenMemoria = '';

    if (message.text) {
      console.log(`[Telegram Texto] ${chatId}: ${message.text}`);
      partesUsuario = [{ text: message.text }];
      resumenMemoria = message.text;
    } else if (message.voice || message.audio) {
      const archivo = message.voice || message.audio;
      console.log(`[Telegram Audio] ${chatId}`);
      const base64Audio = await descargarArchivoTelegram(archivo.file_id);
      partesUsuario = [
        { inlineData: { data: base64Audio, mimeType: archivo.mime_type || 'audio/ogg' } },
        { text: 'Escucha esta nota de voz que te enviaron y respóndele con tu personalidad de Orejas.' }
      ];
      resumenMemoria = '[El usuario envió una nota de voz]';
    } else if (message.photo && message.photo.length > 0) {
      const fotoMayor = message.photo.at(-1);
      const pieDeFoto = message.caption || 'Mira esta imagen y dime qué opinas o ayúdame con ella.';
      console.log(`[Telegram Foto] ${chatId}: ${pieDeFoto}`);
      const base64Foto = await descargarArchivoTelegram(fotoMayor.file_id);
      partesUsuario = [
        { inlineData: { data: base64Foto, mimeType: 'image/jpeg' } },
        { text: pieDeFoto }
      ];
      resumenMemoria = `[El usuario envió una imagen: ${pieDeFoto}]`;
    } else {
      return;
    }

    const respuestaIA = await preguntarGemini(`tg_${chatId}`, partesUsuario, resumenMemoria);

    const host = ['api', 'telegram', 'org'].join('.');
    const urlTelegram = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/sendMessage';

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
    const respuestaIA = await preguntarGemini(`wa_${from}`, [{ text: texto }], texto);

    const metaHost = ['graph', 'facebook', 'com'].join('.');
    const urlMeta = 'https://' + metaHost + '/v21.0/' + PHONE_NUMBER_ID + '/messages';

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
