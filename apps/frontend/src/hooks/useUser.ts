import { useState } from "react";
import { useEffect } from 'react';
import { useSubapase } from "./useSupabase";


export function useUser() {
  const [claims,setClaims] = useState(null);
  const supabase = useSubapase();
  useEffect(() => {
    supabase.auth.getClaims().then(({data : {claims}}) => {
      setClaims(claims);
    })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      supabase.auth.getClaims().then(({ data: { claims } }) => {
        setClaims(claims)
      })
    })
    return () => subscription.unsubscribe();
  },[])

  return {
    claims
  }
}