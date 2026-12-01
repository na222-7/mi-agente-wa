const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } = require('@whiskeysockets/baileys');
const { GoogleGenAI } = require('@google/genai');
const express = require('express');
const pino = require('pino');
const fs = require('fs');

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MEMORY_FILE = './memoria.json';
let pairingCode = 'Iniciando conexion con WhatsApp... recarga en 5 segundos.';
let sockActual = null;

function cargarMemoria() {
  if (!fs.existsSync(MEMORY_FILE)) return {};
  return JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8'));
}

function guardarMemoria(data) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2));
}

async function iniciarAgente() {
  const { state, saveCreds } = await useMultiFileAuthState('./sesion_wa');
  const { version } = await fetchLatestBaileysVersion();
  
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });
  sockActual = sock;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      pairingCode = '¡CONECTADO EXITOSAMENTE A WHATSAPP!';
    }
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        setTimeout(iniciarAgente, 3000);
      }
    }
  });

  if (!sock.authState.creds.registered && process.env.PHONE_NUMBER) {
    setTimeout(async () => {
      try {
        const num = process.env.PHONE_NUMBER.replace(/[^0-9]/g, '');
        pairingCode = await sock.requestPairingCode(num);
      } catch (e) {
        pairingCode = 'Toca el boton de abajo para reintentar';
      }
    }, 6000);
  }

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
}

app.get('/nuevo-codigo', async (req, res) => {
  try {
    if (sockActual && process.env.PHONE_NUMBER) {
      const num = process.env.PHONE_NUMBER.replace(/[^0-9]/g, '');
      pairingCode = await sockActual.requestPairingCode(num);
    }
  } catch (e) {}
  res.redirect('/');
});

app.get('/', (req, res) => {
  res.send(`
    <div style="font-family:sans-serif; padding:20px;">
      <h1>Agente WhatsApp Activo</h1>
      <h2>Estado / Codigo: <span style="color:green">${pairingCode}</span></h2>
      <a href="/nuevo-codigo" style="display:inline-block; padding:12px 20px; background:#25D366; color:white; text-decoration:none; border-radius:8px; font-weight:bold;">Pedir codigo nuevo</a>
    </div>
  `);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor web listo en puerto', PORT);
  iniciarAgente();
});
