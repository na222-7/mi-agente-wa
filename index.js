import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } from '@whiskeysockets/baileys';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import pino from 'pino';
import fs from 'fs';

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MEMORY_FILE = './memoria.json';
let estado = 'Toca el boton verde para generar el codigo QR';
let qrTexto = '';
let sockActual = null;

function cargarMemoria() {
  if (!fs.existsSync(MEMORY_FILE)) return {};
  return JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8'));
}

function guardarMemoria(data) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2));
}

async function iniciarAgente(limpiar = false) {
  try {
    if (sockActual) {
      try { sockActual.end(undefined); } catch (e) {}
      sockActual = null;
    }

    if (limpiar && fs.existsSync('./sesion_wa')) {
      fs.rmSync('./sesion_wa', { recursive: true, force: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState('./sesion_wa');
    const { version } = await fetchLatestBaileysVersion();
    
    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: ['Ubuntu', 'Chrome', '20.0.04']
    });
    sockActual = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        qrTexto = qr;
        estado = 'Escanea este codigo QR con tu WhatsApp:';
      }
      if (connection === 'open') {
        qrTexto = '';
        estado = '¡CONECTADO EXITOSAMENTE A WHATSAPP!';
      }
      if (connection === 'close') {
        const errMsg = lastDisconnect?.error?.message || 'desconocido';
        const code = lastDisconnect?.error?.output?.statusCode;
        estado = `Cerrado (${code} - ${errMsg}). Toca el boton verde.`;
        if (code !== DisconnectReason.loggedOut && sock.authState.creds.registered) {
          setTimeout(() => iniciarAgente(false), 3000);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
      const msg = messages;
      if (!msg || !msg.message || msg.key.fromMe) return;
      const chatId = msg.key.remoteJid;
      const texto = msg.message.conversation || msg.message.extendedTextMessage?.text;
      if (!texto) return;

      const memoria = cargarMemoria();
      if (!memoria[chatId]) memoria[chatId] = [];
      memoria[chatId].push({ rol: 'Usuario', texto });
      if (memoria[chatId].length > 15) memoria[chatId].shift();

      const historial = memoria[chatId].map(m => `${m.rol}: ${m.texto}`).join('\n');
      const prompt = `Eres un agente inteligente y util en WhatsApp. Recuerdas el historial con este usuario para resolver sus dudas de forma natural y directa.\n\nHistorial reciente:\n${historial}\n\nResponde al ultimo mensaje:`;

      try {
        const res = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt
        });
        const respuesta = res.text;
        memoria[chatId].push({ rol: 'Agente', texto: respuesta });
        guardarMemoria(memoria);
        await sock.sendMessage(chatId, { text: respuesta });
      } catch (err) {
        console.error('Error Gemini:', err);
      }
    });
  } catch (err) {
    estado = 'Error interno: ' + err.message;
  }
}

app.get('/nuevo-qr', (req, res) => {
  qrTexto = '';
  estado = 'Conectando con WhatsApp...';
  iniciarAgente(true);
  setTimeout(() => res.redirect('/'), 4000);
});

app.get('/', (req, res) => {
  const imgQR = qrTexto 
    ? `<br><img src="https://qrserver.com{encodeURIComponent(qrTexto)}" style="margin:20px 0; border:8px solid #25D366; border-radius:12px;"/><br>` 
    : '';
  res.send(`
    <div style="font-family:sans-serif; padding:20px; text-align:center;">
      <meta http-equiv="refresh" content="5">
      <h1>Agente WhatsApp Activo</h1>
      <h3 style="color:#25D366">${estado}</h3>
      ${imgQR}
      <a href="/nuevo-qr" style="display:inline-block; padding:12px 20px; background:#25D366; color:white; text-decoration:none; border-radius:8px; font-weight:bold;">Generar Codigo QR</a>
    </div>
  `);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor web listo en puerto', PORT);
  iniciarAgente(false);
});
