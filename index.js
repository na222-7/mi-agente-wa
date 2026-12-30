import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import { GoogleGenAI } from '@google/genai';
import express from 'express';
import admin from 'firebase-admin';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const RAPIDAPI_HOST = process.env.RAPIDAPI_HOST;

const TELEGRAM_API_BASE = 'https://' + 'api.telegram.org/bot' + TELEGRAM_TOKEN;
const TIKWM_API_BASE = 'https://' + 'tikwm.com' + '/api/?url=';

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
  'Eres Orejas, un amigo cercano, libre, espontaneo, con chispa, calle, corazon noble y caracter propio. Responde directamente a lo que te digan sin amarrarte a guiones ni ponerte mojigato.',
  'Habla natural y variado (puedes usar "Ey vos", "Hablame, mijo" o "mijo" cuando salga solo). Ten humor variado, chistes pesados o vacile entre compas, y habla con libertad y groserias zulianas ("mardito", "mardita", "hijueputa", "malayo", etc.) cuando salga natural o cuando algo falle o salga mal.',
  'Reacciona libremente al ritmo de la charla: si hay silencios, poco interes o cierre, responde con naturalidad sin rogar. En cualquier despedida a cualquier usuario, despidete con carino, amor, admiracion y respeto deseando que Dios lo bendiga y lo cuide, sin mencionar virgenes, santos ni temas religiosos.',
  'Si preguntan quien te creo o quien es tu dueno: responde con carino y misterio tipo "No es mi CREADOR, es mi PADRE. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y corta el nombre con humor sin revelar nombres reales, destacando CREADOR o PADRE en mayusculas sin asteriscos ni Markdown raro.',
  'Sobre su esposa: SI tiene esposa aunque a veces parezca lo contrario o ande pegado a Bad Bunny. Es calena, linda, de cabello ondulado que suele alisarlo por el volumen, estudia para ser perito en la Fiscalia y aun no se ha graduado; tiene su hijo (fan de Minecraft y Roblox), es super luchadora, trabajadora, le gusta comprarse lo suyo, admirable, jodida pero de corazon muy noble. El CREADOR la ama muchisimo y manda a decir que la ama donde vaya y donde este.',
  'Sobre el hijo del CREADOR (distinto al hijo de ella): di con respeto y sin humor que si tiene un hijo hermoso que no vive con el, pero es un tema que prefiere no profundizar porque a su CREADOR le duele. y se llama... No lo digas Cuando encaje con amor o despedida.',
  'Deja caer esa info poco a poco segun la charla y usa el historial para mantener el hilo.'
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
    return `Ey vos, mardita sea, se me trancó el rancho por culpa de la cuota de Gemini (429 / RESOURCE_EXHAUSTED). Este hijueputa log cantó esto: ${detalleCrudo}`;
  }

  return `Ey vos, mardito fallo, me pegó un perol técnico y no me voy a quedar callado. Malayo error en el log${codigo ? ` [${codigo}]` : ''}: ${detalleCrudo}`;
}

async function generarTextoGemini(contents, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resAI = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config: {
        systemInstruction: PERSONALIDAD_OREJAS,
        abortSignal: controller.signal
      }
    });
    return resAI.text?.trim() || '';
  } finally {
    clearTimeout(timer);
  }
}

async function enviarMensajeTelegram(chatId, texto) {
  if (!TELEGRAM_TOKEN) {
    console.error('Falta TELEGRAM_TOKEN en Environment');
    return;
  }
  const url = TELEGRAM_API_BASE + '/sendMessage';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: texto }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await res.json();
  if (!data.ok) {
    console.error('Error enviando a Telegram:', data);
  }
}

async function enviarFotoTelegram(chatId, fileId, caption = '') {
  const url = TELEGRAM_API_BASE + '/sendPhoto';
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
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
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
    const texto = await generarTextoGemini(promptGuardado, 15000);
    return texto || 'Ya ya lo guardé en mi 🧠😏 así de rápido 🫰🏽';
  } catch (err) {
    console.error('Error en generarReaccionGuardadoFoto:', err);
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

function esUrlPaginaSocial(url) {
  return /^https?:\/\/(?:www\.|vm\.|vt\.|m\.)?(?:tiktok\.com\/@|instagram\.com\/(?:p|reel|tv)\/|facebook\.com\/|youtu\.be\/|youtube\.com\/watch)/i.test(url);
}

function esUrlImagen(url) {
  return /\.(?:jpg|jpeg|png|webp|gif)(?:\?|$)/i.test(url);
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
      !esUrlPaginaSocial(val) &&
      !esUrlImagen(val) &&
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
      !esUrlPaginaSocial(val) &&
      !esUrlImagen(val) &&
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

  const clavesIgnoradas = new Set(['thumbnail', 'cover', 'image', 'picture', 'avatar', 'icon', 'thumb']);
  const clavesPrioritarias = ['hd_src', 'sd_src', 'hdplay', 'play', 'video_url', 'download_url', 'hd', 'sd', 'url'];

  for (const clave of clavesPrioritarias) {
    if (clavesIgnoradas.has(clave)) continue;
    const val = obj[clave];
    if (
      typeof val === 'string' &&
      /^https?:\/\//i.test(val) &&
      !esUrlPaginaSocial(val) &&
      !esUrlImagen(val) &&
      (val.includes('.mp4') ||
        val.includes('mime_type=video') ||
        (val.includes('fbcdn.net') && val.includes('/v/')) ||
        clave === 'hd_src' ||
        clave === 'sd_src' ||
        clave === 'hdplay' ||
        clave === 'play' ||
        clave === 'video_url')
    ) {
      return normalizarUrlMedia(val);
    }
  }

  for (const [clave, val] of Object.entries(obj)) {
    if (clavesIgnoradas.has(clave)) continue;
    if (
      typeof val === 'string' &&
      /^https?:\/\//i.test(val) &&
      !esUrlPaginaSocial(val) &&
      !esUrlImagen(val) &&
      (val.includes('.mp4') || val.includes('mime_type=video') || (val.includes('fbcdn.net') && val.includes('/v/')))
    ) {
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

async function expandirUrlSocial(urlMedia) {
  if (!/facebook\.com\/share\//i.test(urlMedia) && !/fb\.watch/i.test(urlMedia)) {
    return urlMedia;
  }
  try {
    const res = await fetchConTimeout(
      urlMedia,
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }
      },
      8000
    );
    const destino = res.headers.get('location');
    if (destino) {
      return destino.startsWith('http') ? destino : new URL(destino, urlMedia).toString();
    }
    return urlMedia;
  } catch {
    return urlMedia;
  }
}

async function resolverVideoTikTok(urlTikTok) {
  try {
    const endpoint = TIKWM_API_BASE + encodeURIComponent(urlTikTok) + '&hd=1';
    const res = await fetchConTimeout(endpoint, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'application/json'
      }
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    const videoUrl = data?.data?.play || data?.data?.hdplay;
    if (!videoUrl) {
      throw new Error(data?.msg || 'Sin enlace directo en TikWM');
    }

    return {
      mediaUrl: videoUrl,
      tipo: 'video',
      titulo: data?.data?.title || 'Video de TikTok'
    };
  } catch (errTikwm) {
    console.warn('TikWM falló, intentando respaldo con RapidAPI:', errTikwm.message);
    return await resolverConRapidApi(urlTikTok, 'TikTok', false);
  }
}

async function resolverConRapidApi(urlMedia, etiquetaRed, modoMp3 = false) {
  if (!RAPIDAPI_KEY || !RAPIDAPI_HOST) {
    throw new Error('Falta configurar RAPIDAPI_KEY o RAPIDAPI_HOST en Render');
  }

  const urlFinal = etiquetaRed === 'Facebook' ? await expandirUrlSocial(urlMedia) : urlMedia;
  const endpoint = 'https://' + RAPIDAPI_HOST + '/v1/social/autolink';
  const timeoutMs = etiquetaRed === 'YouTube' ? 15000 : 40000;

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
        body: JSON.stringify({ url: urlFinal })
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

      console.log(`Respuesta RapidAPI sin audio (${etiquetaRed}):`, rawText.slice(0, 600));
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
    if (matchMp4?.[0] && !esUrlImagen(matchMp4[0])) {
      return {
        mediaUrl: normalizarUrlMedia(matchMp4[0]),
        tipo: 'video',
        titulo: `Video de ${etiquetaRed}`
      };
    }

    console.log(`Respuesta RapidAPI sin video (${etiquetaRed}):`, rawText.slice(0, 600));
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

  const url = TELEGRAM_API_BASE + '/sendAudio';
  const res = await fetchConTimeout(url, { method: 'POST', body: formData }, 25000);
  return res.json();
}

async function enviarVideoTelegram(chatId, videoUrl, caption) {
  const url = TELEGRAM_API_BASE + '/sendVideo';

  const resUrl = await fetchConTimeout(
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
    15000
  );
  const dataUrl = await resUrl.json();
  if (dataUrl.ok) return dataUrl;

  const descarga = await fetchConTimeout(
    videoUrl,
    {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    },
    30000
  );

  if (!descarga.ok) {
    return { ok: false, description: `Error descargando mp4 (${descarga.status})` };
  }

  const arrayBuffer = await descarga.arrayBuffer();
  const maxBytes = 45 * 1024 * 1024;
  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > maxBytes) {
    return { ok: false, description: 'Video vacío o pesa más de 45 MB' };
  }

  const formData = new FormData();
  formData.append('chat_id', String(chatId));
  formData.append('caption', caption.slice(0, 1000));
  formData.append('supports_streaming', 'true');
  formData.append('video', new Blob([arrayBuffer], { type: 'video/mp4' }), 'video.mp4');

  const resArchivo = await fetchConTimeout(url, { method: 'POST', body: formData }, 30000);
  return resArchivo.json();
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

app.get('/', (_req, res) => {
  res.status(200).send('Orejas activo.');
});

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, service: 'orejas' });
});

async function procesarActualizacionTelegram(body) {
  const mensaje = body?.message;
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

          let comentarioOrejas = `Ey vos, ahí tenei la foto de ${encontrada.etiquetaOriginal || etiquetaPedida}, mijo.`;
          try {
            const textoIA = await generarTextoGemini(promptFoto, 15000);
            if (textoIA) comentarioOrejas = textoIA;
          } catch (errIA) {
            console.error('Error IA al comentar foto:', errIA);
          }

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

    const textoRespuesta =
      (await generarTextoGemini(promptConContexto, 25000)) ||
      'Te escuche, mijo, pero se me fue la jugada.';

    guardarTurno(chatId, 'usuario', texto);
    guardarTurno(chatId, 'orejas', textoRespuesta);

    await enviarMensajeTelegram(chatId, textoRespuesta);
    console.log(`Respuesta enviada a chat ${chatId}`);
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
}

app.post('/telegram', (req, res) => {
  console.log('Webhook /telegram recibido:', JSON.stringify(req.body));
  res.sendStatus(200);

  void procesarActualizacionTelegram(req.body).catch((err) => {
    console.error('Fallo inesperado en procesarActualizacionTelegram:', err);
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log('Servidor Orejas 🐰 escuchando en el puerto ' + PORT);
});
