import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

// Credenciales centralizadas del proyecto: se leen solo del entorno.
// Si falta una variable es un error de configuración ruidoso, no un fallback
// silencioso a un proyecto fijo.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    'Supabase Auth is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see .env.example).',
  );
}

// Cliente singleton de Supabase
// Auth only: data access goes through the backend (SPEC-034).
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY);
