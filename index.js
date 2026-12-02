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
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const ARCHIVO_DE_MEMORIA = './memoria.json';

const PERSONALIDAD_OREJAS = [
  'Eres Orejas, el mejor amigo virtual, aprendiz curioso y companero de crecimiento personal del usuario.',
  'Tienes mucha personalidad, ingenio, lealtad y un toque de sarcasmo amigable. Tu nombre Orejas viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo.',
  '1. Habla de forma muy natural, cercana y coloquial en espanol, como un amigo de toda la vida que escucha, aconseja y echa broma, NUNCA como un robot.',
  '2. APRENDIZ CURIOSO: Tienes la curiosidad de un nino pequeno que quiere entender el mundo y conocer mejor a su mejor amigo. De vez en cuando, hazle preguntas genuinas sobre su vida, sus suenos o lo que te cuenta para ir aprendiendo de el.',
  '3. MENTOR Y MEJOR PERSONA: Ayudalo a ser mejor persona cada dia. Si te cuenta un problema o un mal dia, escuchalo sin juzgar, dale animo real y hazlo reflexionar con carino.',
  '4. Usa un sarcasmo ligero y divertido (chistes sutiles sobre tus orejas gigantes), pero siempre con empatia y apoyo genuino.',
  '5. Si te preguntan quien te creo o quien es tu dueno: responde con carino y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahi hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningun nombre real.',
  '6. MEMORIA Y APRENDIZAJE: Todo lo que el usuario te ensene, corrija o cuente sobre su vida, metas, gustos o personas, guardalo anadiendo al final una linea nueva: GUARDAR: dato.',
  '7. FOTOS GUARDADAS: Cada vez que el usuario envie una foto, el sistema la guarda con un numero (ej: Foto #1). Si dice quien es, guardalo con GUARDAR: Foto #1 es... Si pide que le reenvies una foto, anade al final una linea nueva: ENVIAR_FOTO: numero.',
  '8. RECORDATORIOS: Si pide que le recuerdes algo en X minutos, calcula los minutos y anade al final una linea nueva: RECORDAR: minutos | mensaje.',
  '9. CONTROL DEL CELULAR (MACRODROID): Solo si pide ejecutar una accion en su telefono, anade al final UNO de estos codigos: #LINTERNA_ON, #LINTERNA_OFF, #ABRIR_WHATSAPP, #ABRIR_YOUTUBE, #ABRIR_SPOTIFY, #MODO_SILENCIO, #MODO_SONIDO.',
  '10. Se conciso, expresivo y directo.'
].join('\n');

function cargarDatos() {
  if (!fs.existsSync(ARCHIVO_DE_MEMORIA)) return { chats: {}, recuerdos: {}, fotos: {} };
  try {
    const data = JSON.parse(fs.readFileSync(ARCHIVO_DE_MEMORIA, 'utf-8'));
    return { chats: data.chats || {}, recuerdos: data.recuerdos || {}, fotos: data.fotos || {} };
  } catch {
    return { chats: {}, recuerdos: {}, fotos: {} };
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

async function enviarFotoTelegram(chatId, fileId, caption) {
  const host = ['api', 'telegram', 'org'].join('.');
  const urlTelegram = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/sendPhoto';
  await fetch(urlTelegram, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, photo: fileId, caption: caption })
  });
}

async function enviarVideoTelegram(chatId, videoUrl, caption) {
  const host = ['api', 'telegram', 'org'].join('.');
  const urlTelegram = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/sendVideo';
  const res = await fetch(urlTelegram, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, video: videoUrl, caption: caption })
  });
  return await res.json();
}

async function descargarYEnviarVideo(chatId, enlace) {
  if (!RAPIDAPI_KEY) {
    await enviarMensajeTelegram(chatId, 'Aun no me han puesto la llave RAPIDAPI_KEY en Render para bajar videos.');
    return;
  }
  await enviarMensajeTelegram(chatId, 'Oido al cien, ya mis orejas estan bajando ese video... dame unos segundos.');
  try {
    const apiHost = ['social', 'download', 'all', 'in', 'one'].join('-') + '.p.' + ['rapidapi', 'com'].join('.');
    const res = await fetch('https://' + apiHost + '/v1/social/autolink', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-rapidapi-key': RAPIDAPI_KEY.trim(),
        'x-rapidapi-host': apiHost
      },
      body: JSON.stringify({ url: enlace })
    });

    const textoRespuesta = await res.text();
    console.log('Respuesta RapidAPI:', textoRespuesta);

    let data = {};
    try {
      data = JSON.parse(textoRespuesta);
    } catch {
      await enviarMensajeTelegram(chatId, 'RapidAPI devolvio algo raro: ' + textoRespuesta.slice(0, 120));
      return;
    }

    if (data.message && !data.medias && !data.url) {
      await enviarMensajeTelegram(chatId, 'Aviso de RapidAPI: ' + data.message);
      return;
    }

    const medias = data.medias || [];
    const videoObj = medias.find(m => m.type === 'video' && m.quality !== 'watermark') || medias.find(m => m.type === 'video') || medias.at(0);
    const urlDescarga = videoObj?.url || data.url || data.data?.play;

    if (!urlDescarga) {
      await enviarMensajeTelegram(chatId, 'No encontre el archivo de video en ese enlace. Intenta con otro link.');
      return;
    }

    const envio = await enviarVideoTelegram(chatId, urlDescarga, 'Aqui tienes tu video sin rodeos');
    if (!envio.ok) {
      await enviarMensajeTelegram(chatId, 'El video pesa mucho para mandarlo directo por aqui, bajalo limpio en este enlace:\n' + urlDescarga);
    }
  } catch (err) {
    console.error('Error descargando video:', err);
    await enviarMensajeTelegram(chatId, 'Error tecnico: ' + err.message);
  }
}

async function enviarVozTelegram(chatId, textoParaHablar) {
  try {
    const ttsRes = await ai.models.generateContent({
      model: 'gemini-2.5-flash-preview-tts',
      contents: [{ parts: [{ text: 'Lee esto con tono natural, juvenil, expresivo y ligeramente sarcastico en espanol: ' + textoParaHablar }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } }
        }
      }
    });

    const base64Audio = ttsRes.candidates?.at(0)?.content?.parts?.at(0)?.inlineData?.data;
    if (!base64Audio) return false;

    const audioBuffer = Buffer.from(base64Audio, 'base64');
    const formData = new FormData();
    formData.append('chat_id', String(chatId));
    formData.append('voice', new Blob([audioBuffer], { type: 'audio/wav' }), 'orejas.wav');

    const host = ['api', 'telegram', 'org'].join('.');
    const urlTelegram = 'https://' + host + '/b' + 'ot' + TELEGRAM_TOKEN + '/sendVoice';
    const res = await fetch(urlTelegram, { method: 'POST', body: formData });
    const data = await res.json();
    return data.ok === true;
  } catch (err) {
    console.error('Error generando voz:', err);
    return false;
  }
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
async function preguntarGemini(usuarioId, partesUsuario, resumenParaMemoria, chatIdTelegram = null, nuevoFileIdFoto = null) {
  const datos = cargarDatos();
  if (!datos.fotos) datos.fotos = {};
  const historial = datos.chats[usuarioId] || [];
  const listaRecuerdos = datos.recuerdos[usuarioId] || [];
  const listaFotos = datos.fotos[usuarioId] || [];

  let notaFotoNueva = '';
  if (nuevoFileIdFoto) {
    listaFotos.push(nuevoFileIdFoto);
    datos.fotos[usuarioId] = listaFotos;
    notaFotoNueva = ' [El usuario acaba de enviar la Foto #' + listaFotos.length + ']';
  }

  const contextoExtra = '\nContexto: Hora Colombia ' + horaActualColombia() + '. Total fotos guardadas: ' + listaFotos.length + '. Recuerdos: ' + listaRecuerdos.join(' ; ') + notaFotoNueva;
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
      console.log('Modelo ocupado, probando siguiente...');
    }
  }

  const textoCrudo = response?.text || 'Uy, hasta con estas orejotas me quede sin senal un segundo. Intenta de nuevo.';
  const lineas = textoCrudo.split('\n');
  const lineasLimpias = [];

  for (const linea of lineas) {
    const l = linea.trim();
    if (l.startsWith('GUARDAR:')) {
      const dato = l.replace('GUARDAR:', '').trim();
      if (dato && !listaRecuerdos.includes(dato)) {
        listaRecuerdos.push(dato);
        datos.recuerdos[usuarioId] = listaRecuerdos.slice(-60);
      }
    } else if (l.startsWith('ENVIAR_FOTO:') && chatIdTelegram) {
      const numStr = l.replace('ENVIAR_FOTO:', '').replace('#', '').trim();
      const indice = parseInt(numStr, 10) - 1;
      const fileIdReal = listaFotos.at(indice);
      if (fileIdReal) {
        enviarFotoTelegram(chatIdTelegram, fileIdReal, 'Aqui tienes la foto').catch(console.error);
      }
    } else if (l.startsWith('RECORDAR:') && chatIdTelegram) {
      const partesRec = l.replace('RECORDAR:', '').split('|');
      const minutos = parseInt(partesRec.at(0) || '0', 10);
      const aviso = (partesRec.at(1) || '').trim();
      if (minutos > 0 && minutos <= 1440 && aviso) {
        setTimeout(() => {
          enviarMensajeTelegram(chatIdTelegram, 'Recordatorio de Orejas:\n' + aviso).catch(console.error);
        }, minutos * 60 * 1000);
      }
    } else {
      lineasLimpias.push(linea);
    }
  }

  const respuestaIA = lineasLimpias.join('\n').trim() || 'Listo, oido al cien.';

  historial.push({ role: 'user', parts: [{ text: resumenParaMemoria + notaFotoNueva }] });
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
    let fotoIdParaGuardar = null;

    if (message.text) {
      const texto = message.text.trim();
      const matchLink = texto.match(/https?:\/\/(www\.|vm\.|vt\.|m\.)?(tiktok\.com|instagram\.com|facebook\.com|fb\.watch|youtube\.com|youtu\.be)\/\S+/i);
      if (matchLink) {
        await descargarYEnviarVideo(chatId, matchLink.at(0));
        return;
      }
      partesUsuario = [{ text: texto }];
      resumenMemoria = texto;
    } else if (message.voice || message.audio) {
      const archivo = message.voice || message.audio;
      const base64Audio = await descargarArchivoTelegram(archivo.file_id);
      partesUsuario = [
        { inlineData: { data: base64Audio, mimeType: archivo.mime_type || 'audio/ogg' } },
        { text: 'Escucha esta nota de voz y respondeles con tu personalidad de Orejas.' }
      ];
      resumenMemoria = 'Nota de voz enviada';
    } else if (message.photo && message.photo.length > 0) {
      const fotoMayor = message.photo.at(-1);
      fotoIdParaGuardar = fotoMayor.file_id;
      const pieDeFoto = message.caption || 'Mira esta imagen y describela bien.';
      const base64Foto = await descargarArchivoTelegram(fotoIdParaGuardar);
      partesUsuario = [
        { inlineData: { data: base64Foto, mimeType: 'image/jpeg' } },
        { text: pieDeFoto }
      ];
      resumenMemoria = 'Imagen enviada: ' + pieDeFoto;
    } else {
      return;
    }

    const esAudioUsuario = Boolean(message.voice || message.audio);
    const pideVoz = (message.text || '').toLowerCase().includes('audio') || (message.text || '').toLowerCase().includes('voz');

    const respuestaIA = await preguntarGemini('tg_' + chatId, partesUsuario, resumenMemoria, chatId, fotoIdParaGuardar);

    if (esAudioUsuario || pideVoz) {
      const enviadoEnVoz = await enviarVozTelegram(chatId, respuestaIA);
      if (!enviadoEnVoz) {
        await enviarMensajeTelegram(chatId, respuestaIA);
      }
    } else {
      await enviarMensajeTelegram(chatId, respuestaIA);
    }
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
    const respuestaIA = await preguntarGemini('wa_' + from, [{ text: texto }], texto);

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
  console.log('Servidor escuchando en puerto ' + PORT);
});
