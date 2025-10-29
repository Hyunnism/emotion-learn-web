// web/src/lib/supabase/types.ts
export type Json =
    | string
    | number
    | boolean
    | null
    | { [key: string]: Json | undefined }
    | Json[];

export interface Database {
    public: {
        Tables: {
            sessions: {
                Row: {
                    id: string;
                    started_at: string;
                    ended_at: string | null;
                    created_at: string;
                    duration_sec: number | null;
                    sample_count: number | null;
                    avg_stress_pct: number | null;
                    dominant_emotion: string | null;
                    advice: string[] | null;
                    notes: string | null;
                    client_agent: string | null;
                    user_id: string | null; // <- penting
                };
                Insert: {
                    id?: string;
                    started_at?: string;
                    ended_at?: string | null;
                    created_at?: string;
                    duration_sec?: number | null;
                    sample_count?: number | null;
                    avg_stress_pct?: number | null;
                    dominant_emotion?: string | null;
                    advice?: string[] | null;
                    notes?: string | null;
                    client_agent?: string | null;
                    user_id?: string | null; // <- penting
                };
                Update: {
                    id?: string;
                    started_at?: string;
                    ended_at?: string | null;
                    created_at?: string;
                    duration_sec?: number | null;
                    sample_count?: number | null;
                    avg_stress_pct?: number | null;
                    dominant_emotion?: string | null;
                    advice?: string[] | null;
                    notes?: string | null;
                    client_agent?: string | null;
                    user_id?: string | null; // <- penting
                };
                Relationships: [];
            };

            session_samples: {
                Row: {
                    id: string;
                    session_id: string;
                    t_offset_sec: number;
                    stress_pct: number;
                    emotion: string;
                    created_at: string;
                    user_id: string | null; // <- ada di schema DB kamu
                };
                Insert: {
                    id?: string;
                    session_id: string;
                    t_offset_sec: number;
                    stress_pct: number;
                    emotion: string;
                    created_at?: string;
                    user_id?: string | null; // <- tambahkan
                };
                Update: {
                    id?: string;
                    session_id?: string;
                    t_offset_sec?: number;
                    stress_pct?: number;
                    emotion?: string;
                    created_at?: string;
                    user_id?: string | null; // <- tambahkan
                };
                Relationships: [];
            };

            user_baselines: {
                Row: {
                    user_id: string;
                    sessions_count: number;
                    mean_iki_ms: number | null;
                    mean_pause_ms: number | null;
                    vis_valence_mean: number | null;
                    vis_arousal_mean: number | null;
                    updated_at: string;
                    mu_stress01: number;
                };
                Insert: {
                    user_id: string;
                    sessions_count?: number;
                    mean_iki_ms?: number | null;
                    mean_pause_ms?: number | null;
                    vis_valence_mean?: number | null;
                    vis_arousal_mean?: number | null;
                    updated_at?: string;
                    mu_stress01?: number;
                };
                Update: {
                    user_id?: string;
                    sessions_count?: number;
                    mean_iki_ms?: number | null;
                    mean_pause_ms?: number | null;
                    vis_valence_mean?: number | null;
                    vis_arousal_mean?: number | null;
                    updated_at?: string;
                    mu_stress01?: number;
                };
                Relationships: [];
            };
        };
        Views: {};
        Functions: {};
        Enums: {};
    };
}
