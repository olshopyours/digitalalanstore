-- Jalankan perintah SQL ini di Supabase SQL Editor untuk menambahkan kolom link contoh produk:
ALTER TABLE public.products
ADD COLUMN IF NOT EXISTS sample_url TEXT DEFAULT '';
