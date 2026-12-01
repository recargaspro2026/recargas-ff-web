export default async function handler(req, res) {
  const {
    TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID,
    SUPABASE_URL,
    SUPABASE_KEY
  } = process.env;

  const sbHeaders = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  };

  if (req.method === "GET") {
    const { orden_id } = req.query;
    if (!orden_id) return res.status(400).json({ error: "Falta orden_id" });

    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/ordenes?orden_id=eq.${encodeURIComponent(orden_id)}&select=orden_id,estado`,
      { headers: sbHeaders }
    );
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(404).json({ error: "Orden no encontrada" });
    }
    return res.status(200).json(rows[0]);
  }

  if (req.method === "POST") {
    const body = req.body || {};

    if (body.callback_query) {
      const cq = body.callback_query;
      const [accion, ordenId] = String(cq.data || "").split(":");
      const nuevoEstado = accion === "aprobar" ? "APROBADO" : "RECHAZADO";

      if (ordenId) {
        await fetch(
          `${SUPABASE_URL}/rest/v1/ordenes?orden_id=eq.${encodeURIComponent(ordenId)}`,
          {
            method: "PATCH",
            headers: sbHeaders,
            body: JSON.stringify({ estado: nuevoEstado })
          }
        );
      }

      if (TELEGRAM_BOT_TOKEN) {
        await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callback_query_id: cq.id,
            text: `Orden ${ordenId}: ${nuevoEstado}`
          })
        });

        if (cq.message && cq.message.chat) {
          await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/editMessageReplyMarkup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: cq.message.chat.id,
              message_id: cq.message.message_id,
              reply_markup: { inline_keyboard: [] }
            })
          });
        }
      }

      return res.status(200).json({ ok: true });
    }

    const { player_id, paquete, monto_bs, referencia } = body;
    if (!player_id || !paquete || !monto_bs || !referencia) {
      return res.status(400).json({ error: "Faltan datos del pedido" });
    }

    const orden_id = "ORD-" + Date.now().toString(36).toUpperCase();

    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/ordenes`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify({
        orden_id,
        player_id: String(player_id),
        paquete: String(paquete),
        monto_bs: Number(monto_bs),
        referencia: String(referencia),
        estado: "PENDIENTE"
      })
    });

    if (!insertRes.ok) {
      const errText = await insertRes.text();
      return res.status(500).json({ error: "Error guardando en Supabase", detalle: errText });
    }

    if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
      const texto =
        `Nueva orden: ${orden_id}\n` +
        `ID Jugador: ${player_id}\n` +
        `Paquete: ${paquete}\n` +
        `Monto: ${monto_bs} Bs\n` +
        `Referencia: ${referencia}`;

      await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: texto,
          reply_markup: {
            inline_keyboard: [[
              { text: "Aprobar recarga", callback_data: `aprobar:${orden_id}` },
              { text: "Rechazar", callback_data: `rechazar:${orden_id}` }
            ]]
          }
        })
      });
    }

    return res.status(200).json({ orden_id, estado: "PENDIENTE" });
  }

  return res.status(405).json({ error: "Método no permitido" });
        }
