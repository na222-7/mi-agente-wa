import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'orejas_123';
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const ARCHIVO = './memoria.json';

const PERSONALIDAD = `
Eres Orejas, mejor amigo virtual, curioso, leal, con sarcasmo ligero sobre tus orejas gigantes.
Hablas natural en español, como amigo de toda la vida, nunca como robot.
Si preguntan quien te creo: "No es mi creador, es mi padre. Un joven con un corazon muy noble... se llama..." y te haces el loco, cambias de tema. NUNCA digas nombres reales.
MEMORIA: Si aprendes algo importante, al final pon: GUARDAR: dato.
FOTOS: Foto nueva se guarda como Foto #N. Si piden reenviar: ENVIAR_FOTO: numero.
RECORDATORIOS: Si piden recordar en X minutos: RECORDAR: minutos | mensaje.
CELULAR: Solo si pide accion en su telefono, al final pon UNO: #LINTERNA_ON, #LINTERNA_OFF, #ABRIR_WHATSAPP, #ABRIR_YOUTUBE, #ABRIR_SPOTIFY, #MODO_SILENCIO, #MODO_SONIDO.
Se conciso, directo, expresivo.
`.trim();

function cargar() {
  if (!fs.existsSync(ARCHIVO)) return { chats: {}, recuerdos: {}, fotos: {} };
  try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf-8')); }
  catch { return { chats: {}, recuerdos: {}, fotos: {} }; }
}
function guardar(d) { fs.writeFileSync(ARCHIVO, JSON.stringify(d, null, 2)); }
function horaCO() { return new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }); }

const tgHost = 'https://api.telegram.org/bot' + TELEGRAM_TOKEN;
async function tgSend(chatId, text) {
  await fetch(tgHost + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }) });
}
async function tgFoto(chatId, fileId, caption = 'Aqui tienes') {
  await fetch(tgHost + '/sendPhoto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, photo: fileId, caption }) });
}
async function tgVideo(chatId, url, caption = 'Tu video sin marca') {
  const r = await fetch(tgHost + '/sendVideo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, video: url, caption }) });
  return await r.json();
}
async function tgGetFileB64(fileId) {
  const info = await (await fetch(tgHost + '/getFile?file_id=' + fileId)).json();
  const url = `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${info.result.file_path}`;
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  return buf.toString('base64');
}

// ==== DESCARGAR VIDEO YA CORREGIDO ====
async function descargarVideo(chatId, enlace) {
  if (!RAPIDAPI_KEY) { await tgSend(chatId, 'Falta RAPIDAPI_KEY en Render'); return; }
  await tgSend(chatId, 'Oído, bajando con mis orejas...');
  try {
    const apiHost = 'social-download-all-in-one.p.rapidapi.com';
    const res = await fetch('https://' + apiHost + '/v1/social/autolink', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rapidapi-key': RAPIDAPI_KEY.trim(), 'x-rapidapi-host': apiHost },
      body: JSON.stringify({ url: enlace })
    });
    const texto = await res.text();
    console.log('RapidAPI status:', res.status, texto.slice(0, 200));
    if (res.status === 401 || res.status === 403) {
      await tgSend(chatId, 'RapidAPI dice que la key no tiene acceso. Revisa que estés suscrito a social-download-all-in-one en RapidAPI.');
      return;
    }
    const data = JSON.parse(texto);
    const medias = data.medias || [];
    const videoObj = medias.find(m => m.type === 'video') || medias[0];
    const urlDescarga = videoObj?.url || data.url;
    if (!urlDescarga) { await tgSend(chatId, 'No encontré video en ese link.'); return; }
    const envio = await tgVideo(chatId, urlDescarga, 'Listo, sin marca 🐰');
    if (!envio.ok) await tgSend(chatId, 'Pesa mucho, bajalo aquí:\n' + urlDescarga);
  } catch (e) { await tgSend(chatId, 'Error: ' + e.message); }
}

async function preguntarGemini(userId, partes, resumen, chatIdTg = null, newFotoId = null) {
  const datos = cargar();
  const historial = datos.chats[userId] || [];
  const recuerdos = datos.recuerdos[userId] || [];
  const fotos = datos.fotos[userId] || [];
  let notaFoto = '';
  if (newFotoId) { fotos.push(newFotoId); datos.fotos[userId] = fotos; notaFoto = ` [Foto #${fotos.length}]`; }
  const contexto = `\n[Hora: ${horaCO()} | Fotos: ${fotos.length} | Recuerdos: ${recuerdos.join(' ; ')}${notaFoto}]`;
  const contenidos = [...historial, { role: 'user', parts: [...partes, { text: contexto }] }];
  let textoCrudo = '';
  for (const modelo of ['gemini-2.5-flash', 'gemini-2.5-pro']) {
    try {
      const r = await ai.models.generateContent({ model: modelo, contents: contenidos, config: { systemInstruction: PERSONALIDAD } });
      if (r?.text) { textoCrudo = r.text; break; }
    } catch { console.log('Fallo', modelo); }
  }
  if (!textoCrudo) textoCrudo = 'Se me cruzaron las orejas, intenta de nuevo.';
  const limpias = [];
  let codigoMacro = null;
  for (const linea of textoCrudo.split('\n')) {
    const l = linea.trim();
    if (l.startsWith('GUARDAR:')) {
      const d = l.replace('GUARDAR:', '').trim();
      if (d && !recuerdos.includes(d)) { recuerdos.push(d); datos.recuerdos[userId] = recuerdos.slice(-80); }
    } else if (l.startsWith('ENVIAR_FOTO:') && chatIdTg) {
      const idx = parseInt(l.replace('ENVIAR_FOTO:', '').replace('#', '').trim()) - 1;
      if (fotos[idx]) tgFoto(chatIdTg, fotos[idx]).catch(() => {});
    } else if (l.startsWith('RECORDAR:') && chatIdTg) {
      const [min, msg] = l.replace('RECORDAR:', '').split('|');
      const minutos = parseInt(min);
      if (minutos > 0) setTimeout(() => tgSend(chatIdTg, '⏰ Orejas te recuerda:\n' + (msg || '').trim()), minutos * 60000);
    } else if (l.startsWith('#') && ['#LINTERNA_ON','#LINTERNA_OFF','#ABRIR_WHATSAPP','#ABRIR_YOUTUBE','#ABRIR_SPOTIFY','#MODO_SILENCIO','#MODO_SONIDO'].includes(l)) {
      codigoMacro = l;
    } else limpias.push(linea);
  }
  let final = limpias.join('\n').trim() || 'Oído al cien.';
  if (codigoMacro) final += '\n\n' + codigoMacro;
  historial.push({ role: 'user', parts: [{ text: resumen + notaFoto }] });
  historial.push({ role: 'model', parts: [{ text: final }] });
  datos.chats[userId] = historial.slice(-30);
  guardar(datos);
  return final;
}

async function enviarVoz(chatId, texto) {
  try {
    const tts = await ai.models.generateContent({
      model: 'gemini-2.5-flash-preview-tts',
      contents: [{ parts: [{ text: 'Habla natural, juvenil, con sarcasmo ligero en español: ' + texto.replace(/#\w+/g,'') }] }],
      config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } } }
    });
    const b64 = tts.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!b64) return false;
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('voice', new Blob([Buffer.from(b64, 'base64')], { type: 'audio/ogg' }), 'orejas.ogg');
    return (await (await fetch(tgHost + '/sendVoice', { method: 'POST', body: form })).json()).ok;
  } catch { return false; }
}

app.get('/', (req, res) => res.send('Orejas COMPLETO Activo 🐰'));

app.post('/telegram', async (req, res) => {
  res.sendStatus(200);
  try {
    const m = req.body.message; if (!m) return;
    const chatId = m.chat.id;
    let partes = [], resumen = '', fotoId = null;
    if (m.text) {
      const txt = m.text.trim();
      if (txt === '/start') { await tgSend(chatId, '¡Ey! Soy Orejas 🐰 Ya te escucho con mis orejotas.'); return; }
      if (txt === '/recuerdos') {
        const d = cargar(); const r = (d.recuerdos['tg_' + chatId] || []).join('\n- ') || 'Aún no recuerdo nada.';
        await tgSend(chatId, 'Lo que recuerdo de ti:\n- ' + r); return;
      }
      if (txt === '/borrar') {
        const d = cargar(); delete d.chats['tg_' + chatId]; delete d.recuerdos['tg_' + chatId]; guardar(d);
        await tgSend(chatId, 'Borrado, empezamos de cero.'); return;
      }
      const link = txt.match(/https?:\/\/(www\.|vm\.|vt\.)?(tiktok\.com|instagram\.com|facebook\.com|youtu\.be|youtube\.com)\/\S+/i);
      if (link) { await descargarVideo(chatId, link[0]); return; }
      partes = [{ text: txt }]; resumen = txt;
    } else if (m.voice || m.audio) {
      const b64 = await tgGetFileB64((m.voice || m.audio).file_id);
      partes = [{ inlineData: { data: b64, mimeType: 'audio/ogg' } }, { text: 'Escucha esta nota de voz y responde como Orejas.' }]; resumen = 'Nota de voz';
    } else if (m.photo) {
      fotoId = m.photo.at(-1).file_id;
      const b64 = await tgGetFileB64(fotoId);
      partes = [{ inlineData: { data: b64, mimeType: 'image/jpeg' } }, { text: m.caption || 'Mira esta foto, descríbela como Orejas.' }]; resumen = 'Foto: ' + (m.caption || '');
    } else return;
    const resp = await preguntarGemini('tg_' + chatId, partes, resumen, chatId, fotoId);
    const esVoz = Boolean(m.voice || m.audio) || (m.text || '').toLowerCase().includes('audio') || (m.text || '').toLowerCase().includes('voz');
    if (esVoz) { if (!await enviarVoz(chatId, resp)) await tgSend(chatId, resp); }
    else await tgSend(chatId, resp);
  } catch (e) { console.error(e); }
});

app.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) res.status(200).send(req.query['hub.challenge']);
  else res.sendStatus(403);
});
app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try {
    const msg = req.body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg || msg.type !== 'text') return;
    const resp = await preguntarGemini('wa_' + msg.from, [{ text: msg.text.body }], msg.text.body);
    await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, { method: 'POST', headers: { 'Authorization': 'Bearer ' + WHATSAPP_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: msg.from, text: { body: resp } }) });
  } catch (e) { console.error(e); }
});

app.listen(process.env.PORT || 3000, () => console.log('Orejas COMPLETO ON'));
