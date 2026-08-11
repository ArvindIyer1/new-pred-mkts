import { createClient } from "@supabase/supabase-js";
import {  useState } from "react";

export function useSubapase(){
  const [supabase,setSupabase] = useState(createClient("https://iehohsndkywvjkweobfx.supabase.co","sb_publishable_JfQVEY_Cs6xuL-jZGImhWg_fTCbYsPX"))
  return supabase;
}