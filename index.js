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
      const respuesta = await consultarOrejas(userId, [
        { text: avisoFoto },
        { inlineData: { mimeType: 'image/jpeg', data: base64Img } }
      ], chatId);

      await enviarMensajeTelegram(chatId, respuesta);
      return;
    }

    if (msg.voice) {
      const base64Audio = await descargarArchivoTelegram(msg.voice.file_id);
      const respuesta = await consultarOrejas(userId, [
        { text: 'Escucha esta nota de voz del usuario y responde de forma natural:' },
        { inlineData: { mimeType: 'audio/ogg', data: base64Audio } }
      ], chatId);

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
