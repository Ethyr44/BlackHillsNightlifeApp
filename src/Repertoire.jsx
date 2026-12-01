import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import SongRow from './SongRow'
import SongMenuModal, { SongKebabButton, getSongCategoryMeta } from './SongMenuModal'
import { extractSetlistsFromProfile } from './utils'

export default function Repertoire({ userId, isOwner, canSuggest, currentUser, profileUser, trigger, setTrigger }) {
  const [songs, setSongs] = useState([])
  const [sideAIds, setSideAIds] = useState([])
  const [sideBIds, setSideBIds] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [menuEntry, setMenuEntry] = useState(null)

  const fetchVaultAndSetlists = async () => {
    if (!userId) return
    setLoading(true)
    const [{ data: uSongs }, { data: prof }] = await Promise.all([
      supabase.from('user_songs').select('*, songs(id, title, artist)').eq('user_id', userId).order('id', { ascending: false }),
      supabase.from('profiles').select('active_setlist, details').eq('id', userId).maybeSingle()
    ])

    const extras = Array.isArray(prof?.details?.extra_vault_songs) ? prof.details.extra_vault_songs : []
    setSongs([...extras, ...(uSongs || [])])

    if (prof) {
      const parsed = extractSetlistsFromProfile(prof)
      setSideAIds(parsed.sideA)
      setSideBIds(parsed.sideB)
    } else {
      setSideAIds([])
      setSideBIds([])
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchVaultAndSetlists()
    const handleSync = () => fetchVaultAndSetlists()
    window.addEventListener('setlistUpdated', handleSync)
    window.addEventListener('vaultUpdated', handleSync)
    return () => {
      window.removeEventListener('setlistUpdated', handleSync)
      window.removeEventListener('vaultUpdated', handleSync)
    }
  }, [userId, trigger])

  useEffect(() => {
    const t = setTimeout(() => {
      const q = searchQuery.toLowerCase().trim()
      if (q.length < 2) { setSearchResults([]); return }
      setSearchResults(songs.filter(e => e.songs?.title?.toLowerCase().includes(q) || e.songs?.artist?.toLowerCase().includes(q)))
    }, 300)
    return () => clearTimeout(t)
  }, [searchQuery, songs])

  const handleSuggestSong = async (songId, title) => {
    const { error } = await supabase.from('notifications').insert([{
      user_id: userId, title: 'Song Suggestion', content: `${currentUser?.username || 'A friend'} suggested you sing "${title}"!`
    }])
    if (!error) alert(`Suggested "${title}"!`)
  }

  const handleReject = async (entryId) => {
    if (!window.confirm('Reject this song suggestion?')) return
    const { error } = await supabase.from('user_songs').delete().eq('id', entryId)
    if (error) { alert('Error rejecting suggestion: ' + error.message); return }
    fetchVaultAndSetlists()
  }

  const displayList = searchQuery.length >= 2 ? searchResults : songs

  return (
    <>
      <div className="rounded-2xl overflow-hidden border border-white/[0.07] bg-white/[0.03]">
        {/* Header toggle */}
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#4f8cff]/10 border border-[#4f8cff]/20 flex items-center justify-center">
              <span className="text-sm">🎒</span>
            </div>
            <div className="text-left">
              <h3 className="text-sm font-bold text-white">{isOwner ? 'My Vault / Songlist' : 'Their Vault'}</h3>
              <p className="text-white/40 text-[10px]">{songs.length} songs saved</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#4f8cff] bg-[#4f8cff]/10 border border-[#4f8cff]/20 px-2 py-0.5 rounded-full">
              {songs.length}
            </span>
            <svg className={`w-4 h-4 text-white/40 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </button>

        {isExpanded && (
          <div className="border-t border-white/[0.06] p-4 space-y-3 animate-fade-in">
            {/* Search */}
            <div className="relative no-text-outline">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30 text-sm">🔍</div>
              <input
                type="text"
                placeholder="Search the vault..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-white/[0.04] border border-white/[0.08] text-white rounded-xl py-2.5 pl-9 pr-4 text-sm focus:outline-none focus:border-[#4f8cff]/50 transition-colors placeholder:text-white/30"
              />
            </div>

            {loading && (
              <div className="text-center py-4">
                <div className="w-5 h-5 border-2 border-[#4f8cff] border-t-transparent rounded-full animate-spin mx-auto" />
              </div>
            )}

            <div className="space-y-2">
              {displayList.map(entry => {
                if (!entry.songs) return null
                const cat = getSongCategoryMeta(entry.category)
                const inA = sideAIds.includes(entry.songs.id)
                const inB = sideBIds.includes(entry.songs.id)

                return (
                  <SongRow
                    key={entry.id}
                    title={entry.songs.title}
                    artist={entry.songs.artist}
                    indexLabel={<span className="text-base">{cat.icon}</span>}
                    badge={
                      (inA || inB) ? (
                        <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 flex-shrink-0">
                          {inA && inB ? 'A & B' : inA ? 'Side A' : 'Side B'}
                        </span>
                      ) : null
                    }
                    isSuggestion={entry.category === 'Suggested'}
                    suggestedBy={entry.suggested_by_username}
                    onReject={isOwner && entry.category === 'Suggested' ? () => handleReject(entry.id) : null}
                    actions={
                      isOwner ? (
                        <SongKebabButton onClick={() => setMenuEntry(entry)} />
                      ) : canSuggest ? (
                        <button
                          onClick={() => handleSuggestSong(entry.songs.id, entry.songs.title)}
                          className="bg-[#4f8cff]/10 text-[#4f8cff] border border-[#4f8cff]/20 px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-[#4f8cff]/20 transition-all"
                        >
                          Suggest
                        </button>
                      ) : null
                    }
                  />
                )
              })}
              {displayList.length === 0 && !loading && (
                <div className="text-center py-6">
                  <p className="text-white/30 text-xs font-medium uppercase tracking-widest">
                    {searchQuery.length >= 2 ? 'No songs match your search' : 'Vault is empty'}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {menuEntry && menuEntry.songs && (
        <SongMenuModal
          song={menuEntry.songs}
          userId={userId}
          vaultEntry={menuEntry}
          onClose={() => setMenuEntry(null)}
          onChanged={() => {
            fetchVaultAndSetlists()
            if (setTrigger) setTrigger(prev => prev + 1)
          }}
        />
      )}
    </>
  )
}
