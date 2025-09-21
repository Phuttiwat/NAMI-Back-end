// api/webhook-line.js
import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

const SB_URL = process.env.SB_URL;
const SB_SERVICE_KEY = process.env.SB_SERVICE_ROLE_KEY;
const CHANNEL_SECRET = process.env.CHANNEL_SECRET;
const CHANNEL_ACCESS_TOKEN = process.env.CHANNEL_ACCESS_TOKEN;

const supabase = createClient(SB_URL, SB_SERVICE_KEY);

// helper: read raw body buffer
async function getRawBody(req) {
    return await new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

function verifyLineSignature(rawBody, signature) {
    const hmac = crypto.createHmac("sha256", CHANNEL_SECRET);
    hmac.update(rawBody);
    const digest = hmac.digest("base64");
    return digest === signature;
}

async function replyLine(replyToken, messages) {
    await fetch("https://api.line.me/v2/bot/message/reply", {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${CHANNEL_ACCESS_TOKEN}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ replyToken, messages }),
    });
}

function buildFlexSimple(rec, origin) {
    const viewUrl = `${origin}/viewer?w=${encodeURIComponent(rec.warranty_code || "")}&c=${encodeURIComponent(rec.chassis_no || "")}`;
    return {
        type: "flex",
        altText: `Warranty ${rec.warranty_code || rec.chassis_no}`,
        contents: {
            type: "bubble",
            body: { type: "box", layout: "vertical", contents: [{ type: "text", text: rec.customer_name || "-" }] },
            footer: {
                type: "box",
                layout: "vertical",
                contents: [{ type: "button", action: { type: "uri", label: "เปิดบัตร", uri: viewUrl } }]
            }
        }
    };
}

export default async function handler(req, res) {
    if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

    const sig = req.headers["x-line-signature"] || "";
    const raw = await getRawBody(req);
    if (!verifyLineSignature(raw, sig)) return res.status(401).send("Invalid signature");

    let body;
    try { body = JSON.parse(raw.toString()); } catch (e) { return res.status(400).send("Bad request"); }

    const origin = `${req.headers["x-forwarded-proto"] || "https"}://${req.headers.host}`;

    for (const event of body.events || []) {
        if (event.type === "message" && event.message?.type === "text") {
            const userInput = String(event.message.text || "").trim().toUpperCase();
            const { data: rec } = await supabase
                .from("warranties")
                .select("*")
                .or(`warranty_code.eq.${userInput},chassis_no.eq.${userInput}`)
                .limit(1)
                .maybeSingle();

            if (rec) {
                const flex = buildFlexSimple(rec, origin);
                await replyLine(event.replyToken, [flex]);
            } else {
                await replyLine(event.replyToken, [{ type: "text", text: "ไม่พบข้อมูลบัตรจากเลขที่ส่งมา" }]);
            }
        }
    }

    res.status(200).json({ ok: true });
}
