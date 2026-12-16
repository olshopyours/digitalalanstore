import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function pickAvailableGroqModel(apiKey: string, hasImage: boolean): Promise<string> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      const json = await res.json();
      const ids: string[] = (json.data || []).map((m: any) => m.id);

      if (hasImage) {
        const visionCandidates = [
          "meta-llama/llama-4-scout-17b-16e-instruct",
          "meta-llama/llama-4-maverick-17b-128e-instruct",
          "llama-3.2-90b-vision-preview",
          "llama-3.2-11b-vision-preview",
        ];
        const foundVision = visionCandidates.find((c) => ids.includes(c)) || ids.find((id) => id.includes("vision") || id.includes("llama-4"));
        if (foundVision) return foundVision;
      }

      const textCandidates = [
        "openai/gpt-oss-120b",
        "llama-3.3-70b-versatile",
        "qwen/qwen3-32b",
        "meta-llama/llama-4-maverick-17b-128e-instruct",
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "llama-3.1-8b-instant",
        "gemma2-9b-it",
      ];
      const foundText = textCandidates.find((c) => ids.includes(c)) || ids.find((id) => !id.includes("whisper") && !id.includes("guard") && !id.includes("tts"));
      if (foundText) return foundText;
    }
  } catch (_) {}
  return hasImage ? "meta-llama/llama-4-scout-17b-16e-instruct" : "llama-3.1-8b-instant";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!GROQ_API_KEY) {
      throw new Error("GROQ_API_KEY belum diatur di Supabase Edge Function Secrets.");
    }

    const { doc_type, form_data, sample_image_base64 } = await req.json();

    const systemPrompt = `Anda adalah asisten administrasi HRD & legal korporat Indonesia yang sangat teliti.
Tugas Anda adalah membuat dokumen surat resmi dalam format HTML murni (tanpa tag <html>, <head>, atau <body>, langsung elemen <div style="width:100%;max-width:170mm;margin:0 auto"> kontainer surat) yang siap dicetak pada kertas A4 (font Times New Roman 11.5pt, warna hitam #000000, line-height 1.5).

ATURAN TATA LETAK WAJIB (SANGAT PENTING):
1. Gunakan Bahasa Indonesia baku sesuai EYD V & KBBI.
2. Untuk tabel data identitas karyawan, JANGAN gunakan garis border sama sekali (style="width:100%;border-collapse:collapse;border:none;margin:10px 0"). Gunakan 3 kolom tanpa garis: Kolom 1 label (width:34%), Kolom 2 tanda titik dua ":" (width:3%), Kolom 3 isi data (width:63%).
3. Pada bagian penutup tanda tangan di kanan bawah surat, WAJIB gunakan struktur blok kanan yang menyatu seperti berikut agar stempel dan TTD menempel tepat di atas nama penandatangan:
   <div style="width:230px;margin-left:auto;margin-top:22px;text-align:center">
     <div>${form_data.issue_city}, ${form_data.issue_date}</div>
     <div style="font-weight:bold;margin-top:2px">${form_data.signer_title}</div>
     <div id="doc-signature-slot" style="position:relative;width:230px;height:76px;margin:4px auto;display:flex;align-items:center;justify-content:center"></div>
     <div style="font-weight:bold;text-decoration:underline">${form_data.signer_name}</div>
   </div>
4. Jika diberikan GAMBAR CONTOH SURAT, tiru semirip mungkin: struktur kop surat (buat versi teks/CSS yang rapi), garis pembatas kop, format nomor surat, judul surat, susunan paragraf, dan gaya bahasa. Ganti seluruh data lama dengan DATA BARU dari pengguna.
5. Keluarkan HANYA kode HTML valid tanpa penjelasan pembuka/penutup dan tanpa markdown backticks (\`\`\`html).`;

    const userTextPrompt = `Buatkan dokumen resmi dengan rincian berikut:
- Jenis Dokumen: ${doc_type}
- Nama Perusahaan: ${form_data.company_name}
- Alamat & Kontak Perusahaan: ${form_data.company_address || "-"}
- Nomor Surat: ${form_data.letter_number || "Otomatis buatkan format nomor surat resmi yang sesuai"}
- Nama Lengkap Karyawan: ${form_data.employee_name}
- NIK / No. KTP / ID Karyawan: ${form_data.employee_id || "-"}
- Tempat, Tanggal Lahir: ${form_data.birth_info || "-"}
- Alamat Karyawan: ${form_data.employee_address || "-"}
- Jabatan / Divisi: ${form_data.position}
- Periode Kerja: ${form_data.start_date} s.d. ${form_data.end_date}
- Alasan Berhenti / Keterangan Tambahan: ${form_data.reason || "Mengundurkan diri secara baik-baik dan telah menyelesaikan seluruh kewajibannya"}
- Kota & Tanggal Terbit Surat: ${form_data.issue_city}, ${form_data.issue_date}
- Nama Penandatangan: ${form_data.signer_name}
- Jabatan Penandatangan: ${form_data.signer_title}
- Instruksi Khusus Tambahan dari Admin: ${form_data.extra_notes || "-"}`;

    const hasImage = Boolean(sample_image_base64);
    const model = await pickAvailableGroqModel(GROQ_API_KEY, hasImage);

    let messages: any[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userTextPrompt },
    ];

    if (hasImage) {
      messages = [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            { type: "text", text: userTextPrompt },
            {
              type: "image_url",
              image_url: { url: sample_image_base64 },
            },
          ],
        },
      ];
    }

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.25,
        max_tokens: 3000,
      }),
    });

    const groqData = await groqRes.json();
    if (!groqRes.ok) {
      throw new Error(groqData?.error?.message || `Gagal memanggil Groq AI (model: ${model})`);
    }

    let htmlResult = groqData.choices?.[0]?.message?.content || "";
    htmlResult = htmlResult
      .replace(/^<think>[\s\S]*?<\/think>\s*/i, "")
      .replace(/^```html\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();

    return new Response(
      JSON.stringify({ success: true, html_content: htmlResult, model_used: model }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
