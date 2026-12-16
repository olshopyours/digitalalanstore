-- =====================================================================
-- SQL SCHEMA: AI PAKLARING & DOKUMEN SURAT (KHUSUS ADMIN - GROQ AI)
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.generated_documents (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  doc_type TEXT NOT NULL,
  company_name TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  letter_number TEXT,
  mode_used TEXT,
  raw_input JSONB,
  html_content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff full access generated_documents" ON public.generated_documents;
CREATE POLICY "Staff full access generated_documents"
ON public.generated_documents
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);
