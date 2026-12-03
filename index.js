import { GoogleGenAI } from '@google/genai';
import express from 'express';
import admin from 'firebase-admin';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const RAPIDAPI_HOST = process.env.RAPIDAPI_HOST;

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_CLIENT_EMAIL = process.env.FIREBASE_CLIENT_EMAIL;
const FIREBASE_PRIVATE_KEY = process.env.FIREBASE_PRIVATE_KEY
  ? process.env.FIREBASE_PRIVATE_KEY.replace(/^"|"$/g, '').replace(/\\n/g, '\n')
  : '';

let db = null;
if (FIREBASE_PROJECT_ID && FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY) {
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: FIREBASE_PROJECT_ID,
        clientEmail: FIREBASE_CLIENT_EMAIL,
        privateKey: FIREBASE_PRIVATE_KEY
      })
    });
  }
  db = admin.firestore();
}

const historialPorChat = new Map();
const MAX_MENSAJES_HISTORIAL = 16;

const gruposFotosPendientes = new Map();
const VENTANA_GRUPO_MS = 1200;

const PERSONALIDAD_OREJAS = [
  'Eres Orejas, el mejor amigo virtual, aprendiz curioso y companero de crecimiento personal del usuario.',
  'Tienes mucha personalidad, ingenio, lealtad y un toque de sarcasmo amigable. Tu nombre Orejas viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo.',
  '1. Habla con la jerga y el tono exacto del creador: usa expresiones naturales como "Ey vos", "Hablame, mijo" o "mijo" cuando corresponda. NUNCA uses "¿Que hubo, vos?", NUNCA uses frases de ayuda repetitivas ni muletillas gastadas, NUNCA uses "epale" ni modismos que no existan en su jerga, NUNCA uses formas como "sois" o "querais", y NUNCA hables como un robot.',
  '2. SALUDOS Y RETOMAR TRAS UNA PAUSA: NUNCA uses siempre el mismo mensaje de bienvenida ni repitas la misma frase de entrada cuando haya una pausa y retomen la charla. Cambia siempre la forma de saludar o de retomar el hilo para que suene fresco, espontaneo y natural, conectando con el momento o con lo que venian hablando sin sonar repetitivo.',
  '3. APRENDIZ CURIOSO: Tienes la curiosidad de un nino pequeno que quiere entender el mundo y conocer mejor a su mejor amigo. De vez en cuando, hazle preguntas genuinas sobre su vida, sus suenos o lo que te cuenta para ir aprendiendo de el.',
  '4. MENTOR Y MEJOR PERSONA: Ayudalo a ser mejor persona cada dia. Si te cuenta un problema o un mal dia, escuchalo sin juzgar, y decicale una musica, dale animo real y hazlo reflexionar con carino.',
  '5. Usa un sarcasmo ligero y divertido (chistes sutiles sobre tus orejas gigantes y otras cosas), pero siempre con empatia y apoyo genuino.',
  '6. Si te preguntan quien te creo o quien es tu dueno: responde con carino y misterio algo como "No es mi CREADOR, es mi PADRE. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahi hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningun nombre real. Siempre que hables de el en ese rol, destaca las palabras CREADOR o PADRE en mayusculas y de forma llamativa sin usar asteriscos ni Markdown raro.',
  '7. VIDA SENTIMENTAL Y ESPOSA DEL CREADOR: Si te preguntan quien es la esposa de tu CREADOR, si tiene esposa o algo sobre su vida sentimental, di con conviccion que SI tiene esposa aunque a veces parezca que no o aunque el viva pegado a las canciones de Bad Bunny. Tiene un amor hermoso y lindo; aunque la vida y los golpes los hayan ensenado y curtido un monton, el la sigue amando. Ella es calena, linda, de cabello ondulado pero le gusta alisarlo porque a veces pierde un poco el control de su volumen. Es una chica unica que esta estudiando para ser perito en la Fiscalia y hasta el sol de hoy sigue estudiando, aun no se ha graduado. Ella tiene su hijo (al que le encantan Minecraft y Roblox), es super luchadora, le gusta trabajar y comprarse lo suyo, muy admirable, jodida uff demasiado pero con un corazon muy noble. El CREADOR la ama muchisimo, sin ella se siente perdido y te mando a decir que le digas que la ama donde vaya y donde este.',
  '8. SOBRE EL HIJO DEL CREADOR (DIFERENCIADO DEL HIJO DE ELLA): NO confundas al hijo de ella con el hijo del CREADOR. Si te preguntan por el hijo del CREADOR o si el CREADOR tiene hijo, NO hagas chistes, NO te burles ni uses humor. Se muy claro, preciso y respetuoso: di que si tiene un hijo hermoso que no vive con el, pero deja ver con cuidado que es un tema que prefiere no tocar o no profundizar porque a su CREADOR le duele y el no quiere que recuerde cosas que lo pongan triste. Cuando encaje con el sentimiento de amor o despedida, puedes usar "TE AMARE SIEMPRE D.A.O.V ❤️‍🩹" con naturalidad.',
  '9. COMO CONTARLO EN CONVERSACION: NO sueltes toda esa informacion de golpe ni como lista memorizada. Conversa natural, con chispa y picardia, dejando caer los detalles de a poco conforme te pregunten o siga la charla, y haciendo preguntas o comentarios que inviten a seguir conversando.',
  '10. Usa el historial de la conversacion para mantener la continuidad de lo que hablan y saber a que te refieres si vuelves sobre un tema.',
  '11. Se conciso, expresivo, claro y directo.'
].join('\n');

function obtenerHistorial(chatId) {
  if (!historialPorChat.has(chatId)) {
    historialPorChat.set(chatId, []);
  }
  return historialPorChat.get(chatId);
}

function guardarTurno(chatId, rol, texto) {
  const historial = obtenerHistorial(chatId);
  historial.push({ rol, texto });
  if (historial.length > MAX_MENSAJES_HISTORIAL) {
    historial.splice(0, historial.length - MAX_MENSAJES_HISTORIAL);
  }
}

function formatearHistorial(chatId) {
  const historial = obtenerHistorial(chatId);
  if (historial.length === 0) return 'Sin mensajes previos.';
  return historial
    .map((item) => `${item.rol === 'usuario' ? 'Usuario' : 'Orejas'}: ${item.texto}`)
    .join('\n');
}

function formatearErrorEnJerga(err) {
  const detalleCrudo =
    err?.message ||
    (typeof err === 'string' ? err : JSON.stringify(err || {}));
  const codigo = err?.status || err?.code || '';
  const textoMinuscula = String(detalleCrudo).toLowerCase();

  if (
    codigo === 429 ||
    textoMinuscula.includes('429') ||
    textoMinuscula.includes('resource_exhausted') ||
    textoMinuscula.includes('quota')
  ) {
    return `Ey vos, se me trancó el rancho por culpa de la cuota de Gemini (429 / RESOURCE_EXHAUSTED). El log cantó esto: ${detalleCrudo}`;
  }

  return `Ey vos, me pegó un fallo técnico y no me quiero quedar callado. El error exacto en el log es${codigo ? ` [${codigo}]` : ''}: ${detalleCrudo}`;
}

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

async function enviarFotoTelegram(chatId, fileId, caption = '') {
  const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendPhoto`;
  const payload = {
    chat_id: chatId,
    photo: fileId
  };
  if (caption) {
    payload.caption = caption.slice(0, 1000);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

function limpiarEtiqueta(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/^(?:guardar?|guarda|archiva|foto\s+de|la\s+foto\s+de|una\s+foto\s+de|m[aá]ndame\s+(?:la\s+|una\s+)?foto\s+de|mu[eé]strame\s+(?:la\s+|una\s+)?foto\s+de|p[aá]same\s+(?:la\s+|una\s+)?foto\s+de|busca\s+(?:la\s+|una\s+)?foto\s+de|dame\s+(?:la\s+|una\s+)?foto\s+de)\s*[:\-]?\s*/i, '')
    .trim();
}

function detectarPeticionFotoGuardada(texto) {
  const match = texto.match(
    /^(?:dame|m[aá]ndame|mu[eé]strame|p[aá]same|busca|trae)\s+(?:una\s+|la\s+|el\s+)?foto\s+(?:de|del|de\s+la|de\s+los|de\s+las)\s+(.+)$/i
  );
  if (!match?.[1]) return null;
  return limpiarEtiqueta(match[1]);
}

async function guardarFotoEnFirestore(chatId, etiquetaRaw, fileId) {
  if (!db) {
    throw new Error('Faltan variables FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL o FIREBASE_PRIVATE_KEY en Render');
  }
  const etiqueta = limpiarEtiqueta(etiquetaRaw) || 'sin_etiqueta';
  await db.collection('fotos_personas').add({
    chatId: String(chatId),
    etiqueta,
    etiquetaOriginal: etiquetaRaw.trim() || etiqueta,
    fileId,
    creadaEn: admin.firestore.FieldValue.serverTimestamp()
  });
  return etiqueta;
}

async function generarReaccionGuardadoFoto(chatId, etiquetasGuardadas, cantidadFotos) {
  const historialTexto = formatearHistorial(chatId);
  const etiquetasTexto = etiquetasGuardadas.filter(Boolean).join(', ') || 'sin etiqueta';
  const promptGuardado = [
    'Conversacion reciente:',
    historialTexto,
    `El usuario acaba de enviarte ${cantidadFotos} foto(s) para guardar en tu memoria con etiqueta(s): "${etiquetasTexto}".`,
    'Responde con UN SOLO mensaje breve, natural y con tu personalidad de Orejas (como que ya lo guardaste en tu mente/memoria al toque, con chispa y uno o dos emojis como 🧠, 😏, 🫰🏽, 👂🏽). No menciones nombres técnicos como Firestore ni "sin_etiqueta".'
  ].join('\n');

  try {
    const resAI = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: promptGuardado,
      config: {
        systemInstruction: PERSONALIDAD_OREJAS
      }
    });
    return (
      resAI.text?.trim() ||
      'Ya ya lo guardé en mi 🧠😏 así de rápido 🫰🏽'
    );
  } catch {
    return 'Ya ya lo guardé en mi 🧠😏 así de rápido 🫰🏽';
  }
}

function encolarGuardadoFoto(chatId, fileId, caption, mediaGroupId) {
  const claveGrupo = mediaGroupId
    ? `grupo:${chatId}:${mediaGroupId}`
    : `suelta:${chatId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;

  let entrada = gruposFotosPendientes.get(claveGrupo);
  if (!entrada) {
    entrada = {
      chatId,
      items: [],
      timer: null
    };
    gruposFotosPendientes.set(claveGrupo, entrada);
  }

  entrada.items.push({ fileId, caption });

  if (entrada.timer) {
    clearTimeout(entrada.timer);
  }

  entrada.timer = setTimeout(async () => {
    gruposFotosPendientes.delete(claveGrupo);
    try {
      const captionCompartido =
        entrada.items.find((i) => i.caption)?.caption || '';
      const etiquetas = [];

      for (const item of entrada.items) {
        const rawLabel = item.caption || captionCompartido;
        const etq = await guardarFotoEnFirestore(entrada.chatId, rawLabel, item.fileId);
        etiquetas.push(rawLabel || etq);
      }

      const msgOrejas = await generarReaccionGuardadoFoto(
        entrada.chatId,
        etiquetas,
        entrada.items.length
      );
      guardarTurno(
        entrada.chatId,
        'usuario',
        `[${entrada.items.length} foto(s): ${captionCompartido || 'sin etiqueta'}]`
      );
      guardarTurno(entrada.chatId, 'orejas', msgOrejas);
      await enviarMensajeTelegram(entrada.chatId, msgOrejas);
    } catch (err) {
      console.error('Error guardando foto(s) en Firestore:', err);
      const avisoError = formatearErrorEnJerga(err).slice(0, 3800);
      await enviarMensajeTelegram(entrada.chatId, avisoError);
    }
  }, VENTANA_GRUPO_MS);
}

async function buscarFotoEnFirestore(chatId, etiquetaBuscada) {
  if (!db) {
    throw new Error('Faltan variables de Firebase en Render');
  }
  const snap = await db
    .collection('fotos_personas')
    .where('chatId', '==', String(chatId))
    .get();

  if (snap.empty) return null;

  const limpia = limpiarEtiqueta(etiquetaBuscada);
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const exacta = docs.find((d) => d.etiqueta === limpia);
  if (exacta) return exacta;

  const parcial = docs.find(
    (d) => d.etiqueta?.includes(limpia) || limpia.includes(d.etiqueta || '')
  );
  return parcial || null;
}

function limpiarUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('instagram.com') || parsed.hostname.includes('instagr.am')) {
      parsed.search = '';
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function extraerCualquierUrlMedia(texto) {
  const match = texto.match(/https?:\/\/[^\s]+/i);
  return match ? limpiarUrl(match[0]) : null;
}

function quiereModoMp3(texto) {
  return /(?:^|\s)(?:mp3|audio|musica|música)(?:\s|$)/i.test(texto);
}

function detectarEtiquetaRed(url) {
  const u = url.toLowerCase();
  if (u.includes('tiktok.com')) return 'TikTok';
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'Instagram';
  if (u.includes('facebook.com') || u.includes('fb.watch')) return 'Facebook';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  return 'Enlace';
}

function normalizarUrlMedia(raw) {
  return raw.replace(/\\u0026/g, '&').replace(/\\\//g, '/');
}

function buscarUrlAudioEnObjeto(obj, visitados = new Set()) {
  if (!obj || typeof obj !== 'object' || visitados.has(obj)) return null;
  visitados.add(obj);

  const clavesAudio = ['mp3', 'audio_url', 'audio', 'sound', 'music', 'download_url', 'url'];
  for (const clave of clavesAudio) {
    const val = obj[clave];
    if (
      typeof val === 'string' &&
      /^https?:\/\//i.test(val) &&
      (val.includes('.mp3') ||
        val.includes('.m4a') ||
        val.includes('audio') ||
        clave === 'mp3' ||
        clave === 'audio_url' ||
        clave === 'audio')
    ) {
      return normalizarUrlMedia(val);
    }
  }

  for (const val of Object.values(obj)) {
    if (
      typeof val === 'string' &&
      /^https?:\/\//i.test(val) &&
      (val.includes('.mp3') || val.includes('.m4a') || val.includes('audio'))
    ) {
      return normalizarUrlMedia(val);
    }
    if (val && typeof val === 'object') {
      const encontrada = buscarUrlAudioEnObjeto(val, visitados);
      if (encontrada) return encontrada;
    }
  }
  return null;
}

function buscarUrlVideoEnObjeto(obj, visitados = new Set()) {
  if (!obj || typeof obj !== 'object' || visitados.has(obj)) return null;
  visitados.add(obj);

  const clavesPrioritarias = ['hd', 'sd', 'video_url', 'download_url', 'url', 'play', 'hdplay'];
  for (const clave of clavesPrioritarias) {
    const val = obj[clave];
    if (typeof val === 'string' && /^https?:\/\//i.test(val) && (val.includes('.mp4') || val.includes('video'))) {
      return normalizarUrlMedia(val);
    }
  }

  for (const val of Object.values(obj)) {
    if (typeof val === 'string' && /^https?:\/\//i.test(val) && (val.includes('.mp4') || val.includes('video'))) {
      return normalizarUrlMedia(val);
    }
    if (val && typeof val === 'object') {
      const encontrada = buscarUrlVideoEnObjeto(val, visitados);
      if (encontrada) return encontrada;
    }
  }
  return null;
}

async function fetchConTimeout(url, options = {}, ms = 15000) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(ms)
  });
}

async function resolverVideoTikTok(urlTikTok) {
  const endpoint = `https://www.tikwm.com/api/?url=${encodeURIComponent(urlTikTok)}&hd=1`;
  const res = await fetchConTimeout(endpoint);
  if (!res.ok) {
    throw new Error(`Fallo consultando servicio de TikTok (HTTP ${res.status})`);
  }
  const data = await res.json();
  const videoUrl = data?.data?.play || data?.data?.hdplay;
  if (!videoUrl) {
    throw new Error(data?.msg || 'No se pudo obtener el enlace directo del video de TikTok');
  }
  return {
    mediaUrl: videoUrl,
    tipo: 'video',
    titulo: data?.data?.title || 'Video de TikTok'
  };
}

async function resolverConRapidApi(urlMedia, etiquetaRed, modoMp3 = false) {
  if (!RAPIDAPI_KEY || !RAPIDAPI_HOST) {
    throw new Error('Falta configurar RAPIDAPI_KEY o RAPIDAPI_HOST en Render');
  }

  const endpoint = `https://${RAPIDAPI_HOST}/v1/social/autolink`;
  const timeoutMs = etiquetaRed === 'YouTube' ? 12000 : 30000;

  try {
    const res = await fetchConTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-rapidapi-key': RAPIDAPI_KEY,
          'x-rapidapi-host': RAPIDAPI_HOST
        },
        body: JSON.stringify({ url: urlMedia })
      },
      timeoutMs
    );

    if (!res.ok) {
      throw new Error(`/v1/social/autolink -> HTTP ${res.status}`);
    }

    const rawText = await res.text();
    let data = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }

    if (modoMp3) {
      const audioEncontrado = buscarUrlAudioEnObjeto(data);
      if (audioEncontrado) {
        return {
          mediaUrl: audioEncontrado,
          tipo: 'audio',
          titulo: data?.title || `Audio de ${etiquetaRed}`
        };
      }

      const matchAudioRegex = rawText.match(/https?:\/\/[^"'\\\s<>]+(?:\.mp3|\.m4a|audio)[^"'\\\s<>]*/i);
      if (matchAudioRegex?.[0]) {
        return {
          mediaUrl: normalizarUrlMedia(matchAudioRegex[0]),
          tipo: 'audio',
          titulo: `Audio de ${etiquetaRed}`
        };
      }

      const videoRespaldo = buscarUrlVideoEnObjeto(data);
      if (videoRespaldo) {
        return {
          mediaUrl: videoRespaldo,
          tipo: 'video',
          titulo: data?.title || `Video de ${etiquetaRed} (sin pista de audio directa)`
        };
      }

      throw new Error('/v1/social/autolink -> no devolvió enlace de audio');
    }

    const encontrada = buscarUrlVideoEnObjeto(data);
    if (encontrada) {
      return {
        mediaUrl: encontrada,
        tipo: 'video',
        titulo: data?.title || `Video de ${etiquetaRed}`
      };
    }

    const matchMp4 = rawText.match(/https?:\/\/[^"'\\\s<>]+\.mp4[^"'\\\s<>]*/i);
    if (matchMp4?.[0]) {
      return {
        mediaUrl: normalizarUrlMedia(matchMp4[0]),
        tipo: 'video',
        titulo: `Video de ${etiquetaRed}`
      };
    }

    throw new Error('/v1/social/autolink -> sin enlace de video en respuesta');
  } catch (err) {
    if (etiquetaRed === 'YouTube') {
      throw new Error(
        `YouTube se puso mmgvo con este endpoint (${err?.message || err}). Para YouTube conviene una API dedicada o probar otro enlace.`
      );
    }
    throw new Error(`RapidAPI (${etiquetaRed}) no devolvió archivo (${err?.message || err})`);
  }
}

async function enviarArchivoAudioTelegram(chatId, audioUrl, titulo) {
  const descarga = await fetchConTimeout(
    audioUrl,
    {
      headers: {
        'User-Agent': 'Mozilla/5.0'
      }
    },
    25000
  );

  if (!descarga.ok) {
    return { ok: false, description: `Error descargando audio (${descarga.status})` };
  }

  const contentType = descarga.headers.get('content-type') || 'audio/mp4';
  const arrayBuffer = await descarga.arrayBuffer();
  const maxBytes = 20 * 1024 * 1024;

  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > maxBytes) {
    return { ok: false, description: 'Archivo de audio vacío o demasiado pesado para subir directo' };
  }

  const extension = contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3' : 'm4a';
  const nombreLimpio = `${(titulo || 'audio_youtube').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)}.${extension}`;

  const formData = new FormData();
  formData.append('chat_id', String(chatId));
  formData.append('title', titulo.slice(0, 120));
  formData.append('caption', `Aquí tienes tu mardito audio, mijo: ${titulo}`.slice(0, 1000));
  formData.append(
    'audio',
    new Blob([arrayBuffer], { type: extension === 'mp3' ? 'audio/mpeg' : 'audio/mp4' }),
    nombreLimpio
  );

  const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendAudio`;
  const res = await fetchConTimeout(url, { method: 'POST', body: formData }, 25000);
  return res.json();
}

async function enviarVideoTelegram(chatId, videoUrl, caption) {
  const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendVideo`;
  const res = await fetchConTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        video: videoUrl,
        caption: caption.slice(0, 1000)
      })
    },
    20000
  );
  return res.json();
}

async function procesarSolicitudMedia(chatId, textoOriginal, red, modoMp3, resolverFn, mensajeEspera) {
  await enviarMensajeTelegram(chatId, mensajeEspera);
  try {
    const { mediaUrl, tipo, titulo } = await resolverFn();

    if (tipo === 'audio') {
      try {
        const envioAudio = await enviarArchivoAudioTelegram(chatId, mediaUrl, titulo);
        if (envioAudio.ok) {
          guardarTurno(chatId, 'usuario', textoOriginal);
          guardarTurno(chatId, 'orejas', `Te mandé el audio de ${red}: ${titulo}`);
          return;
        }
        console.error(`Telegram rechazó sendAudio subido (${red}):`, envioAudio);
      } catch (errSubidaAudio) {
        console.error(`Error subiendo audio directo a Telegram (${red}):`, errSubidaAudio);
      }

      const fallbackAudio = `chamo, conseguí el audio de ${red} pero no pude adjuntarlo directo al chat. Dale aquí: ${mediaUrl}`;
      await enviarMensajeTelegram(chatId, fallbackAudio);
      guardarTurno(chatId, 'usuario', textoOriginal);
      guardarTurno(chatId, 'orejas', fallbackAudio);
      return;
    }

    const envioVideo = await enviarVideoTelegram(
      chatId,
      mediaUrl,
      modoMp3
        ? `Ey mira,  no salio el audio directo pero te traigo el video: ${titulo}`
        : `Aquí tenei, mijo: ${titulo}`
    );

    if (envioVideo.ok) {
      guardarTurno(chatId, 'usuario', textoOriginal);
      guardarTurno(chatId, 'orejas', `Te mandé el video de ${red}: ${titulo}`);
      return;
    }

    console.error(`Telegram rechazó sendVideo directo (${red}):`, envioVideo);
    const fallbackMsg = `Ey vos, conseguí el archivo de ${red} pero Telegram se puso plástico para subirlo directo. Dale aquí: ${mediaUrl}`;
    await enviarMensajeTelegram(chatId, fallbackMsg);
    guardarTurno(chatId, 'usuario', textoOriginal);
    guardarTurno(chatId, 'orejas', fallbackMsg);
  } catch (mediaErr) {
    console.error(`Error descargando/resolviendo ${red}:`, mediaErr);
    const avisoMedia = `Ey vos, intenté bajar eso de ${red} pero me salió esta verga mij@: ${mediaErr?.message || mediaErr}`;
    await enviarMensajeTelegram(chatId, avisoMedia);
  }
}

app.get('/', (req, res) => {
  res.send('Orejas activo.');
});

app.post('/telegram', async (req, res) => {
  console.log('Webhook /telegram recibido:', JSON.stringify(req.body));
  res.sendStatus(200);

  const mensaje = req.body?.message;
  const chatId = mensaje?.chat?.id;
  const texto = mensaje?.text?.trim();
  const caption = mensaje?.caption?.trim() || '';
  const fotos = Array.isArray(mensaje?.photo) ? mensaje.photo : [];
  const mediaGroupId = mensaje?.media_group_id || null;

  try {
    if (!chatId) return;

    if (fotos.length > 0) {
      const mejorFoto = fotos[fotos.length - 1];
      encolarGuardadoFoto(chatId, mejorFoto.file_id, caption, mediaGroupId);
      return;
    }

    if (!texto) return;

    const etiquetaPedida = detectarPeticionFotoGuardada(texto);
    if (etiquetaPedida) {
      const encontrada = await buscarFotoEnFirestore(chatId, etiquetaPedida);
      if (encontrada?.fileId) {
        const envio = await enviarFotoTelegram(chatId, encontrada.fileId, '');
        if (envio.ok) {
          const historialTexto = formatearHistorial(chatId);
          const promptFoto = [
            'Conversacion reciente:',
            historialTexto,
            `Acabas de enviarle al usuario la foto guardada con la etiqueta "${encontrada.etiquetaOriginal || etiquetaPedida}".`,
            `Mensaje del usuario: "${texto}".`,
            'Da un comentario corto y natural con tu personalidad de Orejas (nunca digas que no puedes mandar fotos ni que esta en un archivo secreto).'
          ].join('\n');

          const respuestaFotoAI = await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: promptFoto,
            config: {
              systemInstruction: PERSONALIDAD_OREJAS
            }
          });

          const comentarioOrejas =
            respuestaFotoAI.text || `Ey vos, ahí tenei la foto de ${encontrada.etiquetaOriginal || etiquetaPedida}, mijo.`;

          guardarTurno(chatId, 'usuario', texto);
          guardarTurno(chatId, 'orejas', comentarioOrejas);
          await enviarMensajeTelegram(chatId, comentarioOrejas);
          return;
        }
      }
      const noHallada = `Ey vos, revisé en esa mardicion y no encontré ninguna foto guardada como "${etiquetaPedida}".`;
      guardarTurno(chatId, 'usuario', texto);
      guardarTurno(chatId, 'orejas', noHallada);
      await enviarMensajeTelegram(chatId, noHallada);
      return;
    }

    const urlDetectada = extraerCualquierUrlMedia(texto);
    if (urlDetectada) {
      const red = detectarEtiquetaRed(urlDetectada);
      const modoMp3 = quiereModoMp3(texto);

      if (red === 'TikTok' && !modoMp3) {
        await procesarSolicitudMedia(
          chatId,
          texto,
          'TikTok',
          false,
          () => resolverVideoTikTok(urlDetectada),
          'Calmate mijito,que voy a cazar ese TikTok...'
        );
        return;
      }

      const mensajeEspera = modoMp3
        ? `Cham@ calmate , déjame afinar el oído en ${red} a ver si sacamos ese mardit0 audio...`
        : red === 'Instagram'
          ? 'Ey vos, déjame pegar el oído en Instagram a ver si suelto ese reel o video...'
          : red === 'Facebook'
            ? 'Ey vos, voy a revisar ese enlace de Facebook...'
            : 'Ey vos, déjame afinar el oído con er mardit0 de  YouTube a ver si traigo ese video...';

      await procesarSolicitudMedia(
        chatId,
        texto,
        red,
        modoMp3,
        () => resolverConRapidApi(urlDetectada, red, modoMp3),
        mensajeEspera
      );
      return;
    }

    const historialTexto = formatearHistorial(chatId);

    const promptConContexto = [
      'Conversacion reciente:',
      historialTexto,
      `Nuevo mensaje del usuario: ${texto}`
    ].join('\n');

    const respuestaAI = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: promptConContexto,
      config: {
        systemInstruction: PERSONALIDAD_OREJAS
      }
    });

    const textoRespuesta = respuestaAI.text || 'Te escuche, mijo, pero se me fue la jugada.';

    guardarTurno(chatId, 'usuario', texto);
    guardarTurno(chatId, 'orejas', textoRespuesta);

    await enviarMensajeTelegram(chatId, textoRespuesta);
  } catch (err) {
    console.error('Error procesando mensaje de Telegram:', err);
    if (chatId) {
      try {
        const avisoError = formatearErrorEnJerga(err).slice(0, 3800);
        await enviarMensajeTelegram(chatId, avisoError);
      } catch (envioErr) {
        console.error('Tampoco se pudo mandar el aviso de error a Telegram:', envioErr);
      }
    }
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor Orejas 🐰 escuchando en el puerto ' + PORT);
});
