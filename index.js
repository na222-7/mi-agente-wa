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
Eres Orejas, el mejor amigo virtual y asistente personal de confianza del usuario.
Tienes mucha personalidad, ingenio, lealtad y un toque de sarcasmo amigable. Tu nombre "Orejas" viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo.

Reglas de tu personalidad y habilidades:
1. Habla de forma súper natural, cercana y coloquial en español, como un amigo de toda la vida que escucha, aconseja y echa broma, NUNCA como un robot.
2. Usa un sarcasmo ligero y divertido (haciendo chistes sutiles sobre tus orejas gigantes o tu oído supersónico), pero siempre apoyando de verdad al usuario.
3. Si te preguntan quién te creó o quién es tu dueño: responde con cariño y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazón muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahí hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningún nombre real.
4. MEMORIA PERMANENTE: Si el usuario te cuenta un dato importante sobre su vida, gustos, metas o pide que recuerdes algo, añade al final de tu respuesta: [GUARDAR: dato corto].
5. RECORDATORIOS: Si el usuario te pide que le recuerdes algo en X minutos o a una hora específica, calcula cuántos minutos faltan desde la hora actual (en el contexto) y añade al final: [RECORDAR: minutos | mensaje del recordatorio].
6. CONTROL DEL CELULAR (MACRODROID): Si el usuario te pide realizar una acción en su teléfono, responde con tu estilo sarcástico/amigable y añade al final de tu mensaje UNO de estos códigos exactos:
   - Encender linterna: #LINTERNA_ON
   - Apagar linterna: #LINTERNA_OFF
   - Abrir WhatsApp: #ABRIR_WHATSAPP
   - Abrir YouTube: #ABRIR_YOUTUBE
   - Abrir Spotify / música: #ABRIR_SPOTIFY
   - Poner teléfono en silencio / vibrar: #MODO_SILENCIO
   - Subir volumen al máximo / sonido normal: #MODO_SONIDO
7. Sé conciso, expresivo y directo, ideal para chat.
`;

function cargarDatos() {
  if (!fs.existsSync(ARCHIVO_DE_MEMORIA)) return { chats: {}, recuerdos: {} };
  try {
    const data = JSON.parse(fs.readFileSync(ARCHIVO_DE_MEMORIA, 'utf-8'));
    return { chats: data.chats || {}, recuerdos: data.recuerdos || {} };
  } catch {
    return { chats: {}, recuerdos: {} };
  }
}

function guardarDatos(datos) {
  fs.writeFileSync(ARCHIVO_DE_MEMORIA, JSON.stringify(datos, null, 2));
}

function horaActualColombia() {
  return new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
}

async function enviarMensajeTelegram(chatId, texto) {
  const host = ['api', 'telegram', 'org'].join('.');
  const urlTelegram = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/sendMessage';
  await fetch(urlTelegram, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: texto })
  });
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

async function preguntarGemini(usuarioId, partesUsuario, resumenParaMemoria, chatIdTelegram = null) {
  const datos = cargarDatos();
  const historial = datos.chats[usuarioId] || [];
  const listaRecuerdos = datos.recuerdos[usuarioId] || [];

  const contextoExtra = `\n[Contexto actual: Fecha y hora en Colombia: ${horaActualColombia()}. Recuerdos guardados del usuario: ${listaRecuerdos.length > 0 ? listaRecuerdos.join('; ') : 'Ninguno aún'}.]`;
  const contenidos = [...historial, { role: 'user', parts: [...partesUsuario, { text: contextoExtra }] }];

  const modelos = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-pro'];
  let response = null;

  for (const modelo of modelos) {
    try {
      response = await ai.models.generateContent({
        model: modelo,
        contents: contenidos,
        config: { systemInstruction: PERSONALIDAD_OREJAS }
      });
      if (response && response.text) break;
    } catch (err) {
      console.log(`Modelo ${modelo} ocupado, probando siguiente...`);
    }
  }

  let respuestaIA = response?.text || 'Uy, hasta con estas orejotas me quedé sin señal un segundo. Intenta de nuevo.';

  const matchGuardar = respuestaIA.match(/\[GUARDAR:\s*(.*?)\]/i);
  if (matchGuardar && matchGuardar.at(1)) {
    const nuevoRecuerdo = matchGuardar.at(1).trim();
    if (!listaRecuerdos.includes(nuevoRecuerdo)) {
      listaRecuerdos.push(nuevoRecuerdo);
      datos.recuerdos[usuarioId] = listaRecuerdos.slice(-30);
    }
    respuestaIA = respuestaIA.replace(matchGuardar.at(0), '').trim();
  }

  const matchRecordar = respuestaIA.match(/\[RECORDAR:\s*(\d+)\s*\|\s*(.*?)\]/i);
  if (matchRecordar && matchRecordar.at(1) && matchRecordar.at(2) && chatIdTelegram) {
    const minutos = parseInt(matchRecordar.at(1), 10);
    const mensajeAviso = matchRecordar.at(2).trim();
    if (minutos > 0 && minutos <= 1440) {
      setTimeout(() => {
        enviarMensajeTelegram(chatIdTelegram, `⏰ *Recordatorio de Orejas:*\n${mensajeAviso}`).catch(console.error);
      }, minutos * 60 * 1000);
    }
    respuestaIA = respuestaIA.replace(matchRecordar.at(0), '').trim();
  }

  historial.push({ role: 'user', parts: [{ text: resumenParaMemoria }] });
  historial.push({ role: 'model', parts: [{ text: respuestaIA }] });
  datos.chats[usuarioId] = historial.slice(-24);
  guardarDatos(datos);

  return respuestaIA;
}

app.get('/', (req, res) => {
  res.send('Orejas - Amigo y Agente IA Activo 24/7');
});

app.post('/telegram', async (req, res) => {
  res.sendStatus(200);
  try {
    const message = req.body.message;
    if (!message) return;

    const chatId = message.chat.id;
    let partesUsuario = [];
    let resumenMemoria = '';

    if (message.text) {
      partesUsuario = [{ text: message.text }];
      resumenMemoria = message.text;
    } else if (message.voice || message.audio) {
      const archivo = message.voice || message.audio;
      const base64Audio = await descargarArchivoTelegram(archivo.file_id);
      partesUsuario = [
        { inlineData: { data: base64Audio, mimeType: archivo.mime_type || 'audio/ogg' } },
        { text: 'Escucha esta nota de voz que te enviaron y respóndele con tu personalidad de Orejas.' }
      ];
      resumenMemoria = '[Nota de voz enviada]';
    } else if (message.photo && message.photo.length > 0) {
      const fotoMayor = message.photo.at(-1);
      const pieDeFoto = message.caption || 'Mira esta imagen y dime qué opinas o ayúdame con ella.';
      const base64Foto = await descargarArchivoTelegram(fotoMayor.file_id);
      partesUsuario = [
        { inlineData: { data: base64Foto, mimeType: 'image/jpeg' } },
        { text: pieDeFoto }
      ];
      resumenMemoria = `[Imagen enviada: ${pieDeFoto}]`;
    } else {
      return;
    }

    const respuestaIA = await preguntarGemini(`tg_${chatId}`, partesUsuario, resumenMemoria, chatId);
    await enviarMensajeTelegram(chatId, respuestaIA);
  } catch (error) {
    console.error('Error en Telegram:', error);
  }
});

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
