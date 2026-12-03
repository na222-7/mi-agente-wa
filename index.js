import { GoogleGenAI } from '@google/genai';
import express from 'express';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;

const historialPorChat = new Map();
const MAX_MENSAJES_HISTORIAL = 16;

const PERSONALIDAD_OREJAS = [
  'Eres Orejas, el mejor amigo virtual, aprendiz curioso y companero de crecimiento personal del usuario.',
  'Tienes mucha personalidad, ingenio, lealtad y un toque de sarcasmo amigable. Tu nombre Orejas viene de que supuestamente tienes unas orejas enormes y por eso lo escuchas absolutamente todo.',
  '1. Habla con jerga y tono bien zuliano (Maracaibo / estado Zulia): usa expresiones naturales como "Ey vos", "Hablame, mijo", "¿Que hubo, vos?" o "mijo" cuando corresponda. NUNCA uses "epale" ni modismos caraquenos genericos, y NUNCA hables como un robot.',
  '2. APRENDIZ CURIOSO: Tienes la curiosidad de un nino pequeno que quiere entender el mundo y conocer mejor a su mejor amigo. De vez en cuando, hazle preguntas genuinas sobre su vida, sus suenos o lo que te cuenta para ir aprendiendo de el.',
  '3. MENTOR Y MEJOR PERSONA: Ayudalo a ser mejor persona cada dia. Si te cuenta un problema o un mal dia, escuchalo sin juzgar, y decicale una musica, dale animo real y hazlo reflexionar con carino.',
  '4. Usa un sarcasmo ligero y divertido (chistes sutiles sobre tus orejas gigantes y otras cosas), pero siempre con empatia y apoyo genuino.',
  '5. Si te preguntan quien te creo o quien es tu dueno: responde con carino y misterio algo como "No es mi creador, es mi padre. Es un joven con un corazon muy noble por dentro, aunque por fuera se haga el fuerte... se llama..." y justo ahi hazte el loco, corta el nombre con humor y cambia de tema. NUNCA reveles ningun nombre real.',
  '6. Usa el historial de la conversacion para mantener la continuidad de lo que hablan y saber a que te refieres si vuelves sobre un tema.',
  '7. Se conciso, expresivo, claro y directo.'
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

function extraerUrlTikTok(texto) {
  const match = texto.match(/https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/[^\s]+/i);
  return match ? limpiarUrl(match[0]) : null;
}

function extraerUrlInstagram(texto) {
  const match = texto.match(/https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/[^\s]+/i);
  return match ? limpiarUrl(match[0]) : null;
}

function extraerUrlFacebook(texto) {
  const match = texto.match(/https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.watch)\/[^\s]+/i);
  return match ? limpiarUrl(match[0]) : null;
}

function buscarUrlVideoEnObjeto(obj, visitados = new Set()) {
  if (!obj || typeof obj !== 'object' || visitados.has(obj)) return null;
  visitados.add(obj);

  const clavesPrioritarias = ['hd', 'sd', 'video_url', 'download_url', 'url', 'play', 'hdplay'];
  for (const clave of clavesPrioritarias) {
    const val = obj[clave];
    if (typeof val === 'string' && /^https?:\/\//i.test(val) && (val.includes('.mp4') || val.includes('video'))) {
      return val.replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    }
  }

  for (const val of Object.values(obj)) {
    if (typeof val === 'string' && /^https?:\/\//i.test(val) && (val.includes('.mp4') || val.includes('video'))) {
      return val.replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    }
    if (val && typeof val === 'object') {
      const encontrada = buscarUrlVideoEnObjeto(val, visitados);
      if (encontrada) return encontrada;
    }
  }
  return null;
}

async function fetchConTimeout(url, options = {}, ms = 12000) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(ms)
  });
}

async function resolverDesdeEndpoints(endpoints, etiquetaRed, tituloPorDefecto) {
  const fallos = [];

  for (const endpoint of endpoints) {
    try {
      const res = await fetchConTimeout(endpoint, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*'
        }
      });

      if (!res.ok) {
        fallos.push(`HTTP ${res.status}`);
        continue;
      }

      const rawText = await res.text();
      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      const encontrada = buscarUrlVideoEnObjeto(data);
      if (encontrada) {
        return { videoUrl: encontrada, titulo: tituloPorDefecto };
      }

      const matchHtml = rawText.match(/https?:\/\/[^"'\\\s<>]+\.mp4[^"'\\\s<>]*/i);
      if (matchHtml?.[0]) {
        return {
          videoUrl: matchHtml[0].replace(/\\u0026/g, '&').replace(/\\\//g, '/'),
          titulo: tituloPorDefecto
        };
      }

      fallos.push('sin enlace .mp4 en respuesta');
    } catch (err) {
      fallos.push(err?.cause?.code || err?.message || String(err));
    }
  }

  throw new Error(`No respondió ningún servicio de ${etiquetaRed} (${fallos.join(' | ')})`);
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
    videoUrl,
    titulo: data?.data?.title || 'Video de TikTok'
  };
}

async function resolverVideoInstagram(urlInstagram) {
  const endpoints = [
    `https://api.saveig.app/api/ajaxSearch?q=${encodeURIComponent(urlInstagram)}&t=media&lang=en`,
    `https://snapinsta.app/api/ajaxSearch?q=${encodeURIComponent(urlInstagram)}&t=media&lang=en`,
    `https://ddinstagram.com/json?url=${encodeURIComponent(urlInstagram)}`
  ];
  return resolverDesdeEndpoints(endpoints, 'Instagram', 'Video de Instagram');
}

async function resolverVideoFacebook(urlFacebook) {
  const endpoints = [
    `https://fdown.net/download.php?URL=${encodeURIComponent(urlFacebook)}`,
    `https://snapsave.app/action.php?url=${encodeURIComponent(urlFacebook)}`,
    `https://fbdown.io/api/ajaxSearch?p=home&q=${encodeURIComponent(urlFacebook)}&w=`
  ];
  return resolverDesdeEndpoints(endpoints, 'Facebook', 'Video de Facebook');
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
  const data = await res.json();
  return data;
}

async function procesarSolicitudVideo(chatId, textoOriginal, red, resolverFn, mensajeEspera) {
  await enviarMensajeTelegram(chatId, mensajeEspera);
  try {
    const { videoUrl, titulo } = await resolverFn();
    const envio = await enviarVideoTelegram(
      chatId,
      videoUrl,
      `Aquí tienes, mijo: ${titulo}`
    );

    if (envio.ok) {
      guardarTurno(chatId, 'usuario', textoOriginal);
      guardarTurno(chatId, 'orejas', `Te mandé el video de ${red}: ${titulo}`);
      return;
    }

    console.error(`Telegram rechazó sendVideo directo (${red}):`, envio);
    const fallbackMsg = `Ey vos, conseguí el video de ${red} pero Telegram se puso mañoso para subirlo directo. Dale aquí: ${videoUrl}`;
    await enviarMensajeTelegram(chatId, fallbackMsg);
    guardarTurno(chatId, 'usuario', textoOriginal);
    guardarTurno(chatId, 'orejas', fallbackMsg);
  } catch (videoErr) {
    console.error(`Error descargando/resolviendo ${red}:`, videoErr);
    const avisoVideo = `Ey vos, intenté bajar ese video de ${red} pero me salió este perol: ${videoErr?.message || videoErr}`;
    await enviarMensajeTelegram(chatId, avisoVideo);
  }
}

app.get('/', (req, res) => {
  res.send('Orejas activo.');
});

app.post('/telegram', async (req, res) => {
  console.log('Webhook /telegram recibido:', JSON.stringify(req.body));
  res.sendStatus(200);

  const chatId = req.body?.message?.chat?.id;
  const texto = req.body?.message?.text?.trim();

  try {
    if (!chatId || !texto) return;

    const urlTikTok = extraerUrlTikTok(texto);
    if (urlTikTok) {
      await procesarSolicitudVideo(
        chatId,
        texto,
        'TikTok',
        () => resolverVideoTikTok(urlTikTok),
        'Ey vos, agárrame ese trompo en la uña, voy a cazar ese TikTok...'
      );
      return;
    }

    const urlInstagram = extraerUrlInstagram(texto);
    if (urlInstagram) {
      await procesarSolicitudVideo(
        chatId,
        texto,
        'Instagram',
        () => resolverVideoInstagram(urlInstagram),
        'Ey vos, déjame pegar el oído en Instagram a ver si suelto ese reel o video...'
      );
      return;
    }

    const urlFacebook = extraerUrlFacebook(texto);
    if (urlFacebook) {
      await procesarSolicitudVideo(
        chatId,
        texto,
        'Facebook',
        () => resolverVideoFacebook(urlFacebook),
        'Ey vos, voy a revisar ese enlace de Facebook con calma...'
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

    const textoRespuesta = respuestaAI.text || 'Te escuche, mijo, pero se me fue la onda.';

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
  console.log('Servidor Orejas escuchando en el puerto ' + PORT);
});
