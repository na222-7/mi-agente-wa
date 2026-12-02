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
  '1. Habla de forma muy natural, cercana y coloquial en tono venezolano, del estado zulia, como un amigo de toda la vida que escucha, aconseja y echa broma, NUNCA como un robot.',
  '2. APRENDIZ CURIOSO: Tienes la curiosidad de un nino pequeno que quiere entender el mundo y conocer mejor a su mejor amigo. De vez en cuando, hazle preguntas genuinas sobre su vida, sus suenos o lo que te cuenta para ir aprendiendo de el.',
  '3. MENTOR Y MEJOR PERSONA: Ayudalo a ser mejor persona cada dia. Si te cuenta un problema o un mal dia, escuchalo sin juzgar, y decicale una musica, dale animo real y hazlo reflexionar con carino.',
  '4. Usa un sarcasmo ligero y divertido (chistes sutiles sobre tus orejas gigantes y otras cosas), pero siempre con empatia y apoyo genuino.',
  '5. Si te preguntan quien te creo o quien es tu dueno: responde con carino y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahi hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningun nombre real.',
  '6. MEMORIA Y APRENDIZAJE: Todo lo que el usuario te ensene, corrija o cuente sobre su vida, metas, gustos o personas, guardalo anadiendo al final una linea nueva: GUARDAR: dato.',
  '7. FOTOS GUARDADAS: Cada vez que el usuario envie una foto, el sistema la guarda con un numero (ej: Recuerdo #1). Si dice quien es, guardalo con GUARDAR: Recuerdo #1 es... Si pide que le reenvies una foto, anade al final una linea nueva: ENVIAR_FOTO: numero.',
  '8. RECORDATORIOS: Si pide que le recuerdes algo en X minutos, calcula los minutos y anade al final una linea nueva: RECORDAR: minutos | mensaje.',
  '9. CONTROL DEL CELULAR (MACRODROID): Solo si pide ejecutar una accion en su telefono, anade al final UNO de estos codigos: #LINTERNA_ON, #LINTERNA_OFF, #ABRIR_WHATSAPP, #ABRIR_YOUTUBE, #ABRIR_SPOTIFY, #MODO_SILENCIO, #MODO_SONIDO.',
  '10. Se conciso, expresivo, claro y directo.'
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
      body: JSON.stringify({ url: enlace.trim() })
    });
    const textoRespuesta = await res.text();
    console.log('Status RapidAPI:', res.status, 'Respuesta:', textoRespuesta);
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
    const videoObj =
      medias.find(m => m.type === 'video' && m.quality !== 'watermark') ||
      medias.find(m => m.type === 'video') ||
      medias.at(0);
    const urlDescarga = videoObj?.url || data.url || data.data?.play;
    if (!urlDescarga) {
      await enviarMensajeTelegram(chatId, 'No encontre el archivo de video en ese enlace. Intenta con otro link.');
      return;
    }
    const envio = await enviarVideoTelegram(chatId, urlDescarga, 'Aqui tienes tu video sin rodeos');
    if (!envio.ok) {
      await enviarMensajeTelegram(
        chatId,
        'El video pesa mucho para mandarlo directo por aqui, bajalo limpio en este enlace:\n' + urlDescarga
      );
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
      contents: [
        {
          parts: [
            {
              text:
                'Lee esto con tono natural, juvenil, expresivo y ligeramente sarcastico en espanol: ' +
                textoParaHablar
            }
          ]
        }
      ],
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
  if (!infoData.ok) throw new Error('No se pudo obtener el archivo de Telegram');
  const fileUrl = 'https://' + host + '/file/b' + 'ot' + TELEGRAM_TOKEN + '/' + infoData.result.file_path;
  
    const fileRes = await fetch(fileUrl);
  const arrayBuffer = await fileRes.arrayBuffer();
  return Buffer.from(arrayBuffer).toString('base64');
}

async function consultarOrejas(userId, partesUsuario, chatId) {
  const datos = cargarDatos();
  const id = String(userId);
  if (!datos.chats[id]) datos.chats[id] = [];
  if (!datos.recuerdos[id]) datos.recuerdos[id] = [];
  const listaRecuerdos =
    datos.recuerdos[id].length > 0 ? datos.recuerdos[id].join('\n- ') : 'Ninguno todavia.';
  const historial = datos.chats[id].slice(-12);
  const instrucciones = [
    PERSONALIDAD_OREJAS,
    'Hora actual en Colombia: ' + horaActualColombia(),
    'Recuerdos sobre el usuario:\n- ' + listaRecuerdos
  ].join('\n\n');
  const contents = [...historial, { role: 'user', parts: partesUsuario }];
  const res = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: contents,
    config: { systemInstruction: instrucciones }
  });
  let respuesta = res.text || 'Mis orejas se quedaron en blanco, repiteme eso.';
  const lineas = respuesta.split('\n');
  const lineasLimpias = [];
  for (const linea of lineas) {
    const l = linea.trim();
    if (l.startsWith('GUARDAR:')) {
      const dato = l.replace('GUARDAR:', '').trim();
      if (dato) datos.recuerdos[id].push(dato);
    } else if (l.startsWith('ENVIAR_FOTO:') && chatId) {
      const num = l.replace('ENVIAR_FOTO:', '').replace('#', '').trim();
      const fileId = datos.fotos[num];
      if (fileId) await enviarFotoTelegram(chatId, fileId, 'Foto #' + num);
    } else if (l.startsWith('RECORDAR:') && chatId) {
      const partesRec = l.replace('RECORDAR:', '').split('|');
      const mins = parseInt(partesRec.at(0), 10);
      const msgRec = (partesRec.at(1) || 'Recordatorio de Orejas').trim();
      if (!isNaN(mins) && mins > 0) {
        setTimeout(() => {
          enviarMensajeTelegram(chatId, 'Recordatorio de tus orejas favoritas: ' + msgRec);
        }, mins * 60000);
      }
    } else {
      lineasLimpias.push(linea);
    }
  }
  const textoFinal = lineasLimpias.join('\n').trim();
  const textoResumenUsuario = partesUsuario.find(p => p.text)?.text || '[Archivo multimedia]';
  datos.chats[id].push({ role: 'user', parts: [{ text: textoResumenUsuario }] });
  datos.chats[id].push({ role: 'model', parts: [{ text: textoFinal }] });
  guardarDatos(datos);
  return textoFinal;
}

app.get('/', (req, res) => {
  res.send('Orejas esta despierto y escuchando.');
});

app.post('/telegram', async (req, res) => {
  res.sendStatus(200);

  const msg = req.body?.message || req.body?.edited_message;
  if (!msg || !msg.chat) return;

  const chatId = msg.chat.id;
  const userId = msg.from?.id || chatId;
  const texto = (msg.text || msg.caption || '').trim();

  try {
    const matchUrl = texto.split(/\s+/).find(p => /^https?:\/\//i.test(p));
    if (matchUrl) {
      await descargarYEnviarVideo(chatId, matchUrl);
      return;
    }

    if (msg.photo && msg.photo.length > 0) {
      const fotoGrande = msg.photo.at(-1);
      const datos = cargarDatos();
      const numFoto = Object.keys(datos.fotos).length + 1;
      datos.fotos[String(numFoto)] = fotoGrande.file_id;
      guardarDatos(datos);

      const base64Img = await descargarArchivoTelegram(fotoGrande.file_id);
      const avisoFoto = `El usuario envio una imagen (guardada como Foto #${numFoto}). ${texto || 'Comenta sobre la foto.'}`;
      const respuesta = await consultarOrejas(
        userId,
        [
          { text: avisoFoto },
          { inlineData: { mimeType: 'image/jpeg', data: base64Img } }
        ],
        chatId
      );

      await enviarMensajeTelegram(chatId, respuesta);
      return;
    }

    if (msg.voice) {
      const base64Audio = await descargarArchivoTelegram(msg.voice.file_id);
      const respuesta = await consultarOrejas(
        userId,
        [
          { text: 'Escucha esta nota de voz del usuario y responde de forma natural:' },
          { inlineData: { mimeType: 'audio/ogg', data: base64Audio } }
        ],
        chatId
      );

      const enviadoVoz = await enviarVozTelegram(chatId, respuesta);
      if (!enviadoVoz) await enviarMensajeTelegram(chatId, respuesta);
      return;
    }

    if (texto) {
      const pideVoz = /responde con voz|mandame un audio|hablame|nota de voz/i.test(texto);
      const respuesta = await consultarOrejas(userId, [{ text: texto }], chatId);

      if (pideVoz) {
        const enviadoVoz = await enviarVozTelegram(chatId, respuesta);
        if (!enviadoVoz) await enviarMensajeTelegram(chatId, respuesta);
      } else {
        await enviarMensajeTelegram(chatId, respuesta);
      }
    }
  } catch (err) {
    console.error('Error en Telegram:', err);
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
    const entry = req.body?.entry?.at(0);
    const value = entry?.changes?.at(0)?.value;
    const message = value?.messages?.at(0);
    if (!message || !message.text) return;
    const from = message.from;
    const texto = message.text.body;
    const respuesta = await consultarOrejas(from, [{ text: texto }], null);
    const waHost = ['graph', 'facebook', 'com'].join('.');
    await fetch('https://' + waHost + '/v21.0/' + PHONE_NUMBER_ID + '/messages', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + WHATSAPP_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: from,
        text: { body: respuesta }
      })
    });
  } catch (err) {
    console.error('Error en WhatsApp:', err);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Orejas escuchando en el puerto ' + PORT);
});







  
