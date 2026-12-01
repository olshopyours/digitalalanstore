// Supabase Edge Function: supabase/functions/generate-cv/index.ts
// Menyimpan API Key AI secara aman di server-side (Supabase Secrets: GEMINI_API_KEY)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function sortNewestFirst(arr: any[]) {
  if (!Array.isArray(arr)) return [];
  return [...arr].sort((a, b) => {
    const endA = String(a.end_year || "").toLowerCase().includes("sekarang") ? 9999 : parseInt(a.end_year || a.start_year || "0", 10) || 0;
    const endB = String(b.end_year || "").toLowerCase().includes("sekarang") ? 9999 : parseInt(b.end_year || b.start_year || "0", 10) || 0;
    if (endB !== endA) return endB - endA;
    const startA = parseInt(a.start_year || "0", 10) || 0;
    const startB = parseInt(b.start_year || "0", 10) || 0;
    return startB - startA;
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { activation_code, form_data } = await req.json();
    if (!activation_code || !form_data || !form_data.full_name || !form_data.email) {
      return new Response(
        JSON.stringify({ success: false, error: "Data formulir dan kode aktivasi wajib diisi." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY")!;

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 1. Validasi ulang kode aktivasi di server-side
    const { data: codeRow, error: codeErr } = await adminClient
      .from("cv_activation_codes")
      .select("*")
      .eq("code", activation_code.trim().toUpperCase())
      .single();

    if (codeErr || !codeRow) {
      return new Response(JSON.stringify({ success: false, error: "Kode aktivasi tidak valid." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!codeRow.is_active) {
      return new Response(JSON.stringify({ success: false, error: "Kode aktivasi dinonaktifkan." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (codeRow.is_used) {
      return new Response(JSON.stringify({ success: false, error: "Kode aktivasi sudah digunakan." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (codeRow.expires_at && new Date(codeRow.expires_at) < new Date()) {
      return new Response(JSON.stringify({ success: false, error: "Kode aktivasi sudah kedaluwarsa." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Urutkan pengalaman dari terbaru ke terlama
    const sortedWork = sortNewestFirst(form_data.work_experiences || []);
    const sortedOrg = sortNewestFirst(form_data.org_experiences || []);
    const sortedEdu = sortNewestFirst(form_data.educations || []);

    const cleanedInput = {
      ...form_data,
      educations: sortedEdu,
      work_experiences: sortedWork,
      org_experiences: sortedOrg,
    };

    // 2. Panggil AI (Gemini) untuk menyusun CV sesuai KBBI, EYD V & PUEBI tanpa halusinasi
    const systemPrompt = `Anda adalah konsultan karier dan editor profesional Bahasa Indonesia yang menguasai KBBI, EYD Edisi V, dan PUEBI.
Tugas Anda adalah menyusun dan menyempurnakan data CV pelanggan menjadi CV profesional berbahasa Indonesia baku, formal, ringkas, dan berdampak.

ATURAN KETAT (WAJIB DIPATUHI):
1. DILARANG KERAS mengarang perusahaan, institusi pendidikan, organisasi, jabatan, tahun, IPK, pencapaian, sertifikasi, atau kemampuan yang tidak diberikan pelanggan.
2. Perbaiki seluruh ejaan, tanda baca, kapitalisasi, dan tata bahasa agar sesuai KBBI, EYD Edisi V, dan PUEBI. Ubah bahasa informal menjadi profesional.
3. Jika "professional_summary" kosong, buat ringkasan profil profesional 3-4 kalimat yang kuat berdasarkan pendidikan, pengalaman kerja, pengalaman organisasi, dan keahlian yang diberikan pelanggan.
4. Untuk setiap "work_experiences", susun "bullets" (3-4 poin singkat, jelas, diawali kata kerja aktif baku) berdasarkan posisi dan deskripsi pekerjaan yang diberikan. Jika deskripsi kosong, tuliskan tanggung jawab umum yang wajar sesuai jabatan tersebut tanpa mengklaim angka/prestasi fiktif.
5. Untuk setiap "org_experiences", susun "bullets" (2-3 poin singkat dan profesional) berdasarkan jabatan dan deskripsi kegiatan.
6. Untuk "skills", gabungkan keahlian yang diisi pelanggan dengan keahlian relevan yang teridentifikasi langsung dari posisi kerja/organisasi/jurusan pendidikan (minimal 5-8 keahlian relevan, tanpa mengarang sertifikasi).
7. Pertahankan urutan pengalaman dari yang terbaru hingga terlama.
8. Kembalikan HANYA JSON murni valid tanpa markdown backticks dengan struktur:
{
  "full_name": "...",
  "email": "...",
  "phone": "...",
  "address": "...",
  "city": "...",
  "birth_info": "...",
  "photo_data_url": "...",
  "professional_summary": "...",
  "educations": [{"institution":"...","major":"...","start_year":"...","end_year":"...","gpa":"..."}],
  "work_experiences": [{"company":"...","position":"...","start_year":"...","end_year":"...","bullets":["..."]}],
  "org_experiences": [{"organization":"...","role":"...","start_year":"...","end_year":"...","bullets":["..."]}],
  "skills": ["..."],
  "certifications": ["..."],
  "languages": ["..."],
  "achievements": ["..."]
}`;

    const aiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: systemPrompt + "\n\nDATA PELANGGAN:\n" + JSON.stringify(cleanedInput) }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    const aiJson = await aiRes.json();
    const rawText = aiJson?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("Respons AI tidak valid atau kuota API habis.");
    }

    const parsedCv = JSON.parse(rawText);
    // Pastikan foto profil dari input tetap terjaga utuh tanpa terpotong token AI
    parsedCv.photo_data_url = cleanedInput.photo_data_url || "";

    // 3. Tandai kode aktivasi sebagai sudah digunakan (1 kali pakai)
    const { error: updErr } = await adminClient
      .from("cv_activation_codes")
      .update({
        is_used: true,
        used_at: new Date().toISOString(),
        used_by_name: parsedCv.full_name || cleanedInput.full_name,
        used_by_email: parsedCv.email || cleanedInput.email,
      })
      .eq("id", codeRow.id)
      .eq("is_used", false);

    if (updErr) {
      throw new Error("Kode aktivasi gagal dikunci atau sudah dipakai bersamaan.");
    }

    // 4. Simpan riwayat hasil CV ke database
    const { data: savedGen, error: insErr } = await adminClient
      .from("cv_generations")
      .insert([
        {
          activation_code_id: codeRow.id,
          activation_code: codeRow.code,
          cv_type: codeRow.cv_type,
          customer_name: parsedCv.full_name || cleanedInput.full_name,
          customer_email: parsedCv.email || cleanedInput.email,
          customer_phone: parsedCv.phone || cleanedInput.phone || "",
          raw_input: cleanedInput,
          ai_output: parsedCv,
        },
      ])
      .select()
      .single();

    if (insErr) throw insErr;

    return new Response(
      JSON.stringify({
        success: true,
        cv_type: codeRow.cv_type,
        generation_id: savedGen.id,
        cv_data: parsedCv,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || "Terjadi kesalahan server." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
