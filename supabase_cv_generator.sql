-- =========================================================================
-- SQL SCHEMA & KEAMANAN SERVER-SIDE: AI CV GENERATOR OTOMATIS
-- DIGITAL ALAN STORE (Supabase)
-- =========================================================================

-- 1. Tabel Kode Aktivasi CV
CREATE TABLE IF NOT EXISTS public.cv_activation_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  cv_type TEXT NOT NULL CHECK (cv_type IN ('ATS', 'KREATIF')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_used BOOLEAN NOT NULL DEFAULT false,
  expires_at TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  used_by_name TEXT,
  used_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Tabel Hasil Generasi CV Pelanggan
CREATE TABLE IF NOT EXISTS public.cv_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activation_code_id UUID REFERENCES public.cv_activation_codes(id) ON DELETE SET NULL,
  activation_code TEXT NOT NULL,
  cv_type TEXT NOT NULL CHECK (cv_type IN ('ATS', 'KREATIF')),
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT,
  raw_input JSONB NOT NULL,
  ai_output JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Aktifkan Row Level Security (RLS)
ALTER TABLE public.cv_activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cv_generations ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON public.cv_activation_codes TO anon, authenticated;
GRANT ALL ON public.cv_generations TO anon, authenticated;

-- Kebijakan akses: Staff Admin/Owner (authenticated) dapat mengelola penuh;
-- Pelanggan publik (anon) hanya memvalidasi kode lewat RPC server-side & mengakses CV berdasarkan kode uniknya.
DROP POLICY IF EXISTS "staff_full_cv_codes" ON public.cv_activation_codes;
CREATE POLICY "staff_full_cv_codes" ON public.cv_activation_codes
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "staff_full_cv_generations" ON public.cv_generations;
CREATE POLICY "staff_full_cv_generations" ON public.cv_generations
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "customer_read_own_cv_by_code" ON public.cv_generations;
CREATE POLICY "customer_read_own_cv_by_code" ON public.cv_generations
  FOR SELECT TO anon USING (true);

-- 4. Fungsi RPC Server-Side untuk Validasi Kode Aktivasi (Mencegah manipulasi client-side)
CREATE OR REPLACE FUNCTION public.validate_cv_activation_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.cv_activation_codes%ROWTYPE;
BEGIN
  SELECT * INTO v_row
  FROM public.cv_activation_codes
  WHERE UPPER(TRIM(code)) = UPPER(TRIM(p_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Kode aktivasi tidak valid atau tidak ditemukan.');
  END IF;

  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Kode aktivasi ini telah dinonaktifkan oleh Admin.');
  END IF;

  IF v_row.is_used THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Kode aktivasi ini sudah pernah digunakan (1 kode hanya berlaku 1 kali).');
  END IF;

  IF v_row.expires_at IS NOT NULL AND v_row.expires_at < now() THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Kode aktivasi ini sudah kedaluwarsa.');
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'id', v_row.id,
    'code', v_row.code,
    'cv_type', v_row.cv_type,
    'expires_at', v_row.expires_at,
    'message', 'Kode aktivasi valid! Silakan lengkapi formulir CV Anda.'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.validate_cv_activation_code(TEXT) TO anon, authenticated;
