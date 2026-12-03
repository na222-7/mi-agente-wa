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
  '6. NOTICIAS DEL DIA Y CONTINUIDAD: Cuando te pregunten por noticias o actualidad, usa la herramienta de busqueda web para revisar lo que esta pasando hoy y resumelo claro y directo con tu estilo. Usa el historial de la conversacion para saber de que noticia o tema hablan si el usuario pregunta luego "¿que te parecio?" o hace referencia a algo mencionado antes.',
  '7. Se conciso, expresivo, claro y directo.'
].join('\n');

function obtenerFechaHoy() {
  return new Date().toLocaleDateString('es-CO', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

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

    const fechaHoy = obtenerFechaHoy();
    const historialTexto = formatearHistorial(chatId);

    const promptConContexto = [
      `Fecha de hoy: ${fechaHoy}`,
      'Conversacion reciente:',
      historialTexto,
      `Nuevo mensaje del usuario: ${texto}`
    ].join('\n');

    const respuestaAI = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: promptConContexto,
      config: {
        systemInstruction: PERSONALIDAD_OREJAS,
        tools: [{ googleSearch: {} }]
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
  console.log('Servidor Orejas 🐰 escuchando en el puerto ' + PORT);
});
