
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const { GoogleGenAI } = require('@google/genai');
const express = require('express');
const pino = require('pino');
const fs = require('fs');

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MEMORY_FILE = './memoria.json';
let pairingCode = 'Esperando numero de telefono en variable PHONE_NUMBER...';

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


  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered && process.env.PHONE_NUMBER) {
    setTimeout(async () => {
      try {
        const num = process.env.PHONE_NUMBER.replace(/[^0-9]/g, '');
        pairingCode = await sock.requestPairingCode(num);
        console.log('CODIGO DE VINCULACION:', pairingCode);
      } catch (e) {
        pairingCode = 'Error generando codigo: ' + e.message;
      }
    }, 4000);
  }

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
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

app.get('/', (req, res) => {
  res.send(`<h1>Agente WhatsApp Activo</h1><h2>Codigo de vinculacion (8 digitos): <span style="color:green">${pairingCode}</span></h2>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor web listo en puerto', PORT);
  iniciarAgente();
});
