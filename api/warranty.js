// api/warranty.js
import { createClient } from "@supabase/supabase-js";

const SB_URL = process.env.SB_URL;
const SB_SERVICE_KEY = process.env.SB_SERVICE_ROLE_KEY;
const WARRANTY_YEARS = Number(process.env.WARRANTY_YEARS || "8");

const supabase = createClient(SB_URL, SB_SERVICE_KEY);

function addYears(d, y) {
    if (!d) return null;
    const [Y, M, D] = d.split("-").map(Number);
    const dt = new Date(Date.UTC(Y, M - 1, D));
    dt.setUTCFullYear(dt.getUTCFullYear() + y);
    return dt.toISOString().slice(0, 10);
}

export default async function handler(req, res) {
    if (req.method !== "GET") return res.status(405).json({ error: "Method Not Allowed" });

    const w = (req.query.w || "").toString().trim().toUpperCase();
    const c = (req.query.c || "").toString().trim().toUpperCase();

    try {
        const { data: rec, error } = await supabase
            .from("warranties")
            .select("*")
            .or(`warranty_code.eq.${w},chassis_no.eq.${c}`)
            .limit(1)
            .maybeSingle();

        if (error) return res.status(500).json({ error: "db_error", detail: error });
        if (!rec) return res.status(404).json({ error: "not_found" });

        const base = rec.installed_date ?? (rec.updated_at ? String(rec.updated_at).split("T")[0] : null);
        const expire = addYears(base, WARRANTY_YEARS);

        const payload = {
            customer_name: rec.customer_name,
            warranty_code: rec.warranty_code,
            chassis_no: rec.chassis_no,
            plate: rec.plate,
            brand: rec.brand,
            model: rec.model,
            installed_date: base,
            expire_date: expire,
            location: rec.location ?? "NAMI",
            dealer_name: rec.dealer_name,
            installer_name: rec.installer_name,
            warranty_years: WARRANTY_YEARS,
        };
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json(payload);
    } catch (e) {
        console.error(e);
        return res.status(500).json({ error: "internal" });
    }
}
