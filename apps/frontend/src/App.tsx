import axios from "axios";
import { useSubapase } from "./hooks/useSupabase";
import { useUser } from "./hooks/useUser";
import { useEffect, useState } from "react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { Market } from "./types";


function App(){
  const [supabase,setSupabase] = useState(createClient("https://iehohsndkywvjkweobfx.supabase.co","sb_publishable_JfQVEY_Cs6xuL-jZGImhWg_fTCbYsPX"))
  return <AppWrapper supabase = {supabase}></AppWrapper>
}

function AppWrapper({ supabase }: { supabase: SupabaseClient }) {
  const { claims } = useUser(supabase);
  const [token, setToken] = useState<string>("");
  const [markets, setMarkets] = useState<Market[]>([]);
  const [selectedMarket, setSelectedMarket] = useState<Market | null>(null);
  const [activeTab, setActiveTab] = useState<string>("markets");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (supabase) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.access_token) {
          setToken(session.access_token);
        }
      });
    }
  }, [supabase, claims]);

  useEffect(() => {
    fetchMarkets();
  }, []);

  const fetchMarkets = async () => {
    try {
      const response = await fetch("http://localhost:3000/markets");
      const data = await response.json();
      const nextMarkets = data.markets || [];
      setMarkets(nextMarkets);
      setSelectedMarket((current) => (
        current ? nextMarkets.find((market: Market) => market.id === current.id) || current : current
      ));
    } catch (err) {
      console.error("Failed to fetch markets:", err);
    }
  };

  const handleSignIn = async () => {
    if (window.solflare) {
      await supabase.auth.signInWithWeb3({
        chain: 'solana',
        statement: 'I accept the Terms of Service at https://example.com/tos',
        wallet: window.solflare,
      });
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setToken("");
    setSelectedMarket(null);
    setActiveTab("markets");
  };

  const handleSelectMarket = (marketId: string) => {
    const market = markets.find(m => m.id === marketId);
    if (market) {
      setSelectedMarket(market);
      setActiveTab("trading");
    }
  };

  const handleActionComplete = () => {
    setRefreshKey(prev => prev + 1);
    fetchMarkets();
  };

  if (!claims) {
    return (
      <div className="auth-container">
        <div className="auth-box">
          <h1>Prediction Market</h1>
          <p>Please sign in to access the market</p>
          {window.solflare && (
            <button onClick={handleSignIn} className="signin-button">
              Sign in with Solflare
            </button>
          )}
          {!window.solflare && (
            <p>Please install Solflare wallet to continue</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>Prediction Market</h1>
        <button onClick={handleSignOut} className="logout-button">
          Logout
        </button>
      </header>

      <nav className="app-nav">
        <button
          className={activeTab === "markets" ? "active" : ""}
          onClick={() => {
            setActiveTab("markets");
            setSelectedMarket(null);
          }}
        >
          Markets
        </button>
        <button
          className={activeTab === "trading" ? "active" : ""}
          onClick={() => setActiveTab("trading")}
          disabled={!selectedMarket}
        >
          Trading
        </button>
        <button
          className={activeTab === "balance" ? "active" : ""}
          onClick={() => setActiveTab("balance")}
        >
          Balance
        </button>
        <button
          className={activeTab === "positions" ? "active" : ""}
          onClick={() => setActiveTab("positions")}
        >
          Positions
        </button>
        <button
          className={activeTab === "history" ? "active" : ""}
          onClick={() => setActiveTab("history")}
        >
          History
        </button>
      </nav>

      <main className="app-main">
        {activeTab === "markets" && (
          <MarketList markets={markets} onSelectMarket={handleSelectMarket} />
        )}

        {activeTab === "trading" && selectedMarket && (
          <div className="trading-container">
            <MarketDetail
              market={selectedMarket}
              onBack={() => {
                setActiveTab("markets");
                setSelectedMarket(null);
              }}
            />
            <aside className="trade-sidebar">
              <OrderForm
                market={selectedMarket}
                token={token}
                onOrderPlaced={handleActionComplete}
              />
              <SplitMerge
                market={selectedMarket}
                token={token}
                onActionComplete={handleActionComplete}
              />
            </aside>
          </div>
        )}

        {activeTab === "balance" && <Balance token={token} key={refreshKey} />}

        {activeTab === "positions" && (
          <Positions token={token} markets={markets} key={refreshKey} />
        )}

        {activeTab === "history" && (
          <OrderHistory token={token} markets={markets} key={refreshKey} />
        )}

      </main>
    </div>
  );
}


// function App() {
//   const { claims } = useUser();
//   const supabase =  useSubapase();
//   return <div>
//     {!claims && <button onClick={async () => {
//       await supabase.auth.signInWithWeb3({
//         chain: "solana",
//         statement: "I confirm that I am the owner of this wallet",
//       })
//     }}> Signin with Solana</button> }

//     {claims && <button onClick={ async() => {
//       await supabase.auth.signOut();
//     }}>Log Out </button>}

//     <button onClick={async () =>{
//       await supabase.auth.getSession().then(r => {
//         axios.post("http:localhost:3000/buy", {

//         },{
//           headers:{
//             Authorization: r.data.session?.access_token
//           }
//         })
//       })
//     }}>Click here to buy</button>
//   </div>
// }

export default App