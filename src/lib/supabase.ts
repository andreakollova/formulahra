import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = (supabaseUrl && supabaseAnonKey) 
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

/**
 * Interface for lap data stored in Supabase
 */
export interface LapRecord {
  id?: string;
  created_at?: string;
  driver_name: string;
  team_id: string;
  track_id: string;
  lap_time: number;
  telemetry: any[]; // Array of {x, y, angle} at specific time intervals
}
