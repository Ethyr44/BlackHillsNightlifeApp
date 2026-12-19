import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import { getUserLevelInfo, buildAdminLevelDetails } from './utils'

export default function AdminEconomy() {
  const [pointValues, setPointValues] = useState([])
  const [users, setUsers] = useState([])
  const [searchUser, setSearchUser] = useState('')
  const [editingUser, setEditingUser] = useState(null)
  const [savingUser, setSavingUser] = useState(false)
  
  // Streamlined to only the active metrics + debug RPG Level
  const [editLife, setEditLife] = useState(0)
  const [editLeagueScore, setEditLeagueScore] = useState(0)
  const [editLevel, setEditLevel] = useState(1)

  useEffect(() => { fetchData() }, [])

  const fetchData = async () => {
    const { data: pv } = await supabase.from('point_values').select('*').order('action_name')
    if (pv) setPointValues(pv)
  }

  const updateGlobalValue = async (action_name, field, newValue) => {
    await supabase.from('point_values').update({ [field]: parseInt(newValue) || 0 }).eq('action_name', action_name)
    fetchData()
  }

  useEffect(() => {
      const q = searchUser.trim()
      if (!q) {
          setUsers([])
          return
      }
      const timer = setTimeout(async () => {
          const { data } = await supabase
              .from('profiles')
              .select('id, username, account_type, lifestyle_points, league_monthly, details')
              .ilike('username', `%${q}%`)
              .limit(10)
          if (data) setUsers(data)
      }, 180)
      return () => clearTimeout(timer)
  }, [searchUser])

  const searchForUser = async () => {
      if(!searchUser.trim()) return alert("Enter a username to search")
      
      const { data } = await supabase
          .from('profiles')
          .select('id, username, account_type, lifestyle_points, league_monthly, details')
          .ilike('username', `%${searchUser.trim()}%`)
          .limit(10)
      
      if (data) setUsers(data)
  }

  const saveUserPoints = async () => {
      if (!editingUser) return
      setSavingUser(true)
      const nextLife = Math.max(0, Number(editLife) || 0)
      const nextLeague = Math.max(0, Number(editLeagueScore) || 0)
      const nextLevel = Math.max(1, Math.min(999, Math.floor(Number(editLevel) || 1)))
      const nextDetails = buildAdminLevelDetails(editingUser.details, nextLevel)

      const { error } = await supabase.from('profiles').update({
          lifestyle_points: nextLife,
          league_monthly: nextLeague,
          details: nextDetails
      }).eq('id', editingUser.id)

      setSavingUser(false)
      if (error) {
          alert(`Failed to save user changes: ${error.message}`)
          return
      }
      
      setEditingUser(null)
      searchForUser()
  }

  const openEditor = (u) => {
      setEditingUser(u); 
      setEditLife(u.lifestyle_points || 0); 
      setEditLeagueScore(u.league_monthly || 0);
      setEditLevel(getUserLevelInfo(u).level);
  }

  // 🟢 THE FIX: Correctly targets all rows and explicitly handles errors
  const resetMonthlyLeaderboard = async () => {
      if(window.confirm(`Are you SURE you want to reset the Monthly Leaderboard to zero for everyone?`)) {
          const { error } = await supabase
              .from('profiles')
              .update({ league_monthly: 0 })
              .not('id', 'is', null) 
          
          if(!error) {
              alert(`Success: Monthly Leaderboard has been reset.`)
              if (searchUser) searchForUser() // Refresh the user search list to show zeros
          } else {
              console.error("Leaderboard Reset Error:", error)
              alert(`Action Failed: ${error.message} (You may need to update your RLS Policies for the profiles table)`)
          }
      }
  }

  return (
    <div className="space-y-8 animate-fade-in">
        
      {/* GLOBAL VALUES */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800">
        <h3 className="text-2xl font-['Bebas_Neue'] text-blue-400 mb-4 tracking-wider">Global Point Values</h3>
        <p className="text-xs text-gray-400 mb-6">Edit how much actions are worth across the entire platform. Changes take effect instantly.</p>
        
        <div className="space-y-3">
            <div className="grid grid-cols-4 gap-4 text-[10px] font-bold text-gray-500 uppercase tracking-widest pb-2 border-b border-gray-800">
                <div className="col-span-2">Action / Description</div>
                <div className="text-center">Lifestyle Reward</div>
                <div className="text-center">League Reward</div>
            </div>
            {pointValues.map(pv => (
                <div key={pv.action_name} className="grid grid-cols-4 gap-4 items-center bg-black/40 p-3 rounded-lg border border-gray-800">
                    <div className="col-span-2">
                        <div className="text-white font-bold text-sm">{pv.action_name}</div>
                        <div className="text-gray-500 text-[10px]">{pv.description}</div>
                    </div>
                    <input type="number" value={pv.lifestyle_reward} onChange={e => updateGlobalValue(pv.action_name, 'lifestyle_reward', e.target.value)} className="bg-black border border-gray-700 text-white text-center rounded p-2 text-sm focus:border-blue-500 outline-none" />
                    <input type="number" value={pv.league_reward} onChange={e => updateGlobalValue(pv.action_name, 'league_reward', e.target.value)} className="bg-black border border-gray-700 text-white text-center rounded p-2 text-sm focus:border-blue-500 outline-none" />
                </div>
            ))}
        </div>
      </div>

      {/* 🟢 THE FIX: Only one Season Reset Button */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800">
         <h3 className="text-2xl font-['Bebas_Neue'] text-red-400 mb-4 tracking-wider">Season Resets</h3>
         <p className="text-xs text-gray-400 mb-6">Manually clear the active leaderboard. This action cannot be undone.</p>
         <button onClick={resetMonthlyLeaderboard} className="w-full bg-red-900/20 border border-red-500/50 text-red-400 py-4 rounded-xl uppercase font-bold text-sm hover:bg-red-500 hover:text-white transition-all">
             Reset Monthly Leaderboard to 0
         </button>
      </div>

      {/* USER BANK & LEVEL EDITOR */}
      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800">
        <h3 className="text-2xl font-['Bebas_Neue'] text-green-400 mb-1 tracking-wider">Edit User Bank &amp; RPG Level</h3>
        <p className="text-xs text-gray-400 mb-4">Adjust L$, Monthly League Score, or directly set a user&apos;s RPG Level for debugging.</p>
        
        <div className="flex gap-2 mb-6">
            <input type="text" value={searchUser} onChange={e => setSearchUser(e.target.value)} placeholder="Search Username..." className="flex-1 bg-black border border-gray-700 text-white rounded p-3 text-sm focus:border-green-500 outline-none" />
            <button onClick={searchForUser} className="bg-green-600 hover:bg-green-500 text-white font-bold px-6 rounded uppercase tracking-widest text-xs">Search</button>
        </div>

        {editingUser ? (
            <div className="bg-black/50 p-4 rounded-xl border border-green-500/30 space-y-4">
                <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <span className="text-white font-bold text-lg">Editing: {editingUser.username}</span>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40">
                            Lvl {Math.max(1, Math.floor(Number(editLevel) || 1))}
                        </span>
                    </div>
                    <span className="text-[10px] bg-gray-800 px-2 py-1 rounded text-gray-400 uppercase tracking-widest">{editingUser.account_type}</span>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                        <label className="block text-[10px] text-gray-500 uppercase tracking-widest mb-1">Lifestyle Pts (L$)</label>
                        <input type="number" value={editLife} onChange={e => setEditLife(e.target.value)} className="w-full bg-black border border-gray-700 text-white rounded p-2 text-center" />
                    </div>
                    <div>
                        <label className="block text-[10px] text-gray-500 uppercase tracking-widest mb-1">League Score (Monthly)</label>
                        <input type="number" value={editLeagueScore} onChange={e => setEditLeagueScore(e.target.value)} className="w-full bg-black border border-gray-700 text-white rounded p-2 text-center" />
                    </div>
                    <div>
                        <label className="block text-[10px] text-amber-400 uppercase tracking-widest mb-1 font-bold">RPG Level (Debug)</label>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setEditLevel(prev => Math.max(1, (parseInt(prev, 10) || 1) - 1))}
                                className="px-2.5 py-2 rounded bg-gray-800 hover:bg-gray-700 text-white font-bold text-xs"
                            >
                                −
                            </button>
                            <input
                                type="number"
                                min={1}
                                max={999}
                                value={editLevel}
                                onChange={e => setEditLevel(e.target.value)}
                                className="w-full bg-black border border-amber-500/50 text-amber-300 font-bold rounded p-2 text-center outline-none focus:border-amber-400"
                            />
                            <button
                                type="button"
                                onClick={() => setEditLevel(prev => Math.min(999, (parseInt(prev, 10) || 1) + 1))}
                                className="px-2.5 py-2 rounded bg-gray-800 hover:bg-gray-700 text-white font-bold text-xs"
                            >
                                +
                            </button>
                        </div>
                    </div>
                </div>

                {/* Quick Debug Level Presets */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-black/40 px-3 py-2 rounded-lg border border-white/10">
                    <span className="text-[10px] text-gray-400">
                        Synced XP baseline: <strong className="text-amber-300">{((Math.max(1, Math.floor(Number(editLevel) || 1)) - 1) * 1000).toLocaleString()} XP</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                        {[1, 2, 5, 10, 25, 50].map(lvl => (
                            <button
                                key={lvl}
                                type="button"
                                onClick={() => setEditLevel(lvl)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                                    Number(editLevel) === lvl
                                        ? 'bg-amber-500 text-black border-amber-400'
                                        : 'bg-gray-900 text-gray-400 border-gray-700 hover:text-white'
                                }`}
                            >
                                Lvl {lvl}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex gap-2">
                    <button onClick={saveUserPoints} disabled={savingUser} className="flex-1 bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white py-3 rounded-lg text-xs font-bold uppercase tracking-widest transition-colors">
                        {savingUser ? 'Saving...' : 'Save Changes'}
                    </button>
                    <button onClick={() => setEditingUser(null)} className="px-6 border border-gray-700 text-gray-400 hover:text-white rounded-lg text-xs font-bold uppercase transition-colors">Cancel</button>
                </div>
            </div>
        ) : (
            <div className="space-y-2">
                {users.map(u => {
                    const lvlInfo = getUserLevelInfo(u)
                    return (
                        <div key={u.id} className="flex justify-between items-center bg-black/40 p-3 rounded-lg border border-gray-800 hover:border-gray-600">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="text-white font-bold">{u.username}</span>
                                    <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/35">
                                        Lvl {lvlInfo.level}
                                    </span>
                                </div>
                                <div className="text-xs text-gray-500">Life: {u.lifestyle_points||0} | League: {u.league_monthly||0} | XP: {lvlInfo.lifetimeXp.toLocaleString()}</div>
                            </div>
                            <button onClick={() => openEditor(u)} className="bg-gray-800 hover:bg-gray-700 text-white px-4 py-2 rounded text-xs font-bold uppercase tracking-widest">Edit</button>
                        </div>
                    )
                })}
            </div>
        )}
      </div>
    </div>
  )
}