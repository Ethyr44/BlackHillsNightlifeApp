import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import { toast } from './GlobalToast'
import { extractSetlistsFromProfile, updateDualSetlistOnProfile } from './utils'

export const SONG_CATEGORIES = [
  { id: '', label: 'Default', icon: '🎵', badgeClass: 'bg-white/[0.06] text-white/70 border-white/15' },
  { id: 'Fave', label: 'Favorite', icon: '🌟', badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  { id: 'Sung', label: 'Sung', icon: '🕒', badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/35' },
  { id: 'To Sing', label: 'To Sing', icon: '🎤', badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/35' },
]

export function getSongCategoryMeta(cat) {
  if (!cat || cat === 'Default') return SONG_CATEGORIES[0]
  if (cat === 'Suggested') {
    return { id: 'Suggested', label: 'Suggested', icon: '💡', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' }
  }
  return SONG_CATEGORIES.find(c => c.id.toLowerCase() === String(cat).toLowerCase()) || SONG_CATEGORIES[0]
}

export function SongKebabButton({ onClick, title = 'Song Options' }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (onClick) onClick(e)
      }}
      title={title}
      aria-label={title}
      className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] active:scale-95 border border-white/[0.09] text-white/70 hover:text-white flex items-center justify-center transition-all flex-shrink-0"
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="5" r="2" />
        <circle cx="12" cy="12" r="2" />
        <circle cx="12" cy="19" r="2" />
      </svg>
    </button>
  )
}

/**
 * Unified 3-dot mini-menu for editing a song across Songbook, Vault/Songlist, Setlist, and KSocial:
 *  1. Add Song to Vault/Songlist (with duplicate confirmation prompt)
 *  2. Add Song to Setlist (Side A, Side B, or Both — with duplicate confirmation prompt)
 *  3. Song Category (Blank/Default, Favorite, Sung, To Sing)
 *  4. Remove from Vault / Setlist (only shown when applicable)
 */
export default function SongMenuModal({
  song,
  userId,
  vaultEntry = null,       // Optional: specific user_songs row or extra_vault_songs entry
  setlistContext = null,   // Optional: { side: 'A' | 'B', index: number } when opened from a specific setlist slot
  onClose,
  onChanged
}) {
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [sideA, setSideA] = useState([])
  const [sideB, setSideB] = useState([])
  const [activeSide, setActiveSide] = useState('A')
  const [vaultEntries, setVaultEntries] = useState([])
  const [extraVaultSongs, setExtraVaultSongs] = useState([])

  useEffect(() => {
    if (!song?.id || !userId) return
    let mounted = true
    async function loadState() {
      setLoading(true)
      const [{ data: prof }, { data: uSongs }] = await Promise.all([
        supabase.from('profiles').select('active_setlist, details').eq('id', userId).maybeSingle(),
        supabase.from('user_songs').select('*').eq('user_id', userId).eq('song_id', song.id)
      ])
      if (!mounted) return
      const parsed = extractSetlistsFromProfile(prof || {})
      setSideA(parsed.sideA)
      setSideB(parsed.sideB)
      setActiveSide(parsed.activeSide)
      setVaultEntries(uSongs || [])
      const extras = Array.isArray(prof?.details?.extra_vault_songs) ? prof.details.extra_vault_songs : []
      setExtraVaultSongs(extras)
      setLoading(false)
    }
    loadState()
    return () => { mounted = false }
  }, [song?.id, userId])

  if (!song) return null

  const matchingExtras = extraVaultSongs.filter(e => String(e.song_id) === String(song.id))
  const isInVault = vaultEntries.length > 0 || matchingExtras.length > 0 || Boolean(vaultEntry)
  const isInSideA = sideA.some(id => String(id) === String(song.id))
  const isInSideB = sideB.some(id => String(id) === String(song.id))
  const activeVaultEntry = vaultEntry || vaultEntries[0] || matchingExtras[0] || null
  const currentCategory = activeVaultEntry ? (activeVaultEntry.category || '') : null

  const notifySync = () => {
    window.dispatchEvent(new Event('setlistUpdated'))
    window.dispatchEvent(new Event('vaultUpdated'))
    if (onChanged) onChanged()
  }

  // 1. Add Song to Vault / Songlist
  const handleAddToVault = async (categoryOverride = '') => {
    if (!userId || busy) return
    if (isInVault) {
      const proceed = window.confirm('Song already in Songlist, Add anyway?')
      if (!proceed) return
    }

    setBusy(true)
    const { data: inserted, error } = await supabase
      .from('user_songs')
      .insert([{ user_id: userId, song_id: song.id, category: categoryOverride }])
      .select('*')
      .maybeSingle()

    if (error) {
      // If user_songs has a unique constraint on (user_id, song_id), store user-approved duplicate in details.extra_vault_songs
      if (error.code === '23505') {
        const { data: freshProf } = await supabase
          .from('profiles')
          .select('details')
          .eq('id', userId)
          .maybeSingle()
        const prevDetails = freshProf?.details || {}
        const prevExtras = Array.isArray(prevDetails.extra_vault_songs) ? prevDetails.extra_vault_songs : []
        const newExtra = {
          id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user_id: userId,
          song_id: song.id,
          category: categoryOverride,
          is_duplicate_extra: true,
          songs: { id: song.id, title: song.title, artist: song.artist }
        }
        const nextExtras = [newExtra, ...prevExtras]
        const { error: profErr } = await supabase
          .from('profiles')
          .update({ details: { ...prevDetails, extra_vault_songs: nextExtras } })
          .eq('id', userId)
        if (profErr) {
          toast.error('Could not add song: ' + profErr.message)
        } else {
          setExtraVaultSongs(nextExtras)
          toast.success(`Added "${song.title}" to Vault!`)
          notifySync()
          onClose()
        }
      } else {
        toast.error('Error saving song: ' + error.message)
      }
    } else {
      if (inserted) setVaultEntries(prev => [inserted, ...prev])
      toast.success(`Added "${song.title}" to Vault!`)
      notifySync()
      onClose()
    }
    setBusy(false)
  }

  // 2. Add Song to Setlist (Side A, Side B, or Both)
  const handleAddToSetlist = async (target) => {
    if (!userId || busy) return
    const wantsA = target === 'A' || target === 'BOTH'
    const wantsB = target === 'B' || target === 'BOTH'

    const duplicateInA = wantsA && isInSideA
    const duplicateInB = wantsB && isInSideB
    if (duplicateInA || duplicateInB) {
      const proceed = window.confirm('Song already in Songlist, Add anyway?')
      if (!proceed) return
    }

    const nextA = [...sideA]
    const nextB = [...sideB]
    const fullSides = []

    if (wantsA) {
      if (nextA.length >= 7) fullSides.push('Side A')
      else nextA.push(song.id)
    }
    if (wantsB) {
      if (nextB.length >= 7) fullSides.push('Side B')
      else nextB.push(song.id)
    }

    if (fullSides.length > 0 && nextA.length === sideA.length && nextB.length === sideB.length) {
      toast.error(`${fullSides.join(' & ')} is full (Max 7 songs).`)
      return
    }

    setBusy(true)
    const { error } = await updateDualSetlistOnProfile(supabase, userId, {
      sideA: nextA,
      sideB: nextB,
      activeSide: target === 'B' ? 'B' : target === 'A' ? 'A' : activeSide
    })

    if (error) {
      toast.error('Could not update setlist: ' + error.message)
    } else {
      setSideA(nextA)
      setSideB(nextB)
      const label = target === 'BOTH' ? 'Side A & Side B' : `Side ${target}`
      toast.success(
        fullSides.length > 0
          ? `Added to available setlist (${fullSides.join(', ')} full).`
          : `Added "${song.title}" to ${label}!`
      )
      notifySync()
      onClose()
    }
    setBusy(false)
  }

  // 3. Song Category (Blank/Default, Favorite, Sung, To Sing)
  const handleSetCategory = async (newCategory) => {
    if (!userId || busy) return
    setBusy(true)

    if (!activeVaultEntry) {
      // Song isn't in Vault yet -> add it with the selected category!
      const { error } = await supabase
        .from('user_songs')
        .insert([{ user_id: userId, song_id: song.id, category: newCategory }])
      if (error) {
        toast.error('Error setting category: ' + error.message)
      } else {
        const catMeta = getSongCategoryMeta(newCategory)
        toast.success(`Saved to Vault as ${catMeta.label}!`)
        notifySync()
        onClose()
      }
      setBusy(false)
      return
    }

    if (activeVaultEntry.is_duplicate_extra) {
      const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', userId).maybeSingle()
      const prevDetails = freshProf?.details || {}
      const prevExtras = Array.isArray(prevDetails.extra_vault_songs) ? prevDetails.extra_vault_songs : []
      const nextExtras = prevExtras.map(e =>
        e.id === activeVaultEntry.id ? { ...e, category: newCategory } : e
      )
      const { error } = await supabase
        .from('profiles')
        .update({ details: { ...prevDetails, extra_vault_songs: nextExtras } })
        .eq('id', userId)
      if (error) toast.error('Error updating category: ' + error.message)
      else {
        toast.success(`Category set to ${getSongCategoryMeta(newCategory).label}!`)
        notifySync()
        onClose()
      }
    } else {
      const { error } = await supabase
        .from('user_songs')
        .update({ category: newCategory })
        .eq('id', activeVaultEntry.id)
      if (error) toast.error('Error updating category: ' + error.message)
      else {
        toast.success(`Category set to ${getSongCategoryMeta(newCategory).label}!`)
        notifySync()
        onClose()
      }
    }
    setBusy(false)
  }

  // 4A. Remove from Setlist (Side A or Side B)
  const handleRemoveFromSetlist = async (side) => {
    if (!userId || busy) return
    setBusy(true)
    const removeOne = (list, targetIdx = null) => {
      if (targetIdx !== null && targetIdx >= 0 && targetIdx < list.length) {
        return list.filter((_, idx) => idx !== targetIdx)
      }
      const foundIdx = list.findIndex(id => String(id) === String(song.id))
      if (foundIdx === -1) return list
      return list.filter((_, idx) => idx !== foundIdx)
    }

    const nextA = side === 'A' ? removeOne(sideA, setlistContext?.side === 'A' ? setlistContext.index : null) : sideA
    const nextB = side === 'B' ? removeOne(sideB, setlistContext?.side === 'B' ? setlistContext.index : null) : sideB

    const { error } = await updateDualSetlistOnProfile(supabase, userId, {
      sideA: nextA,
      sideB: nextB,
      activeSide
    })
    if (error) {
      toast.error('Could not remove from setlist: ' + error.message)
    } else {
      toast.success(`Removed "${song.title}" from Side ${side}.`)
      notifySync()
      onClose()
    }
    setBusy(false)
  }

  // 4B. Remove from Vault / Songlist
  const handleRemoveFromVault = async () => {
    if (!userId || !activeVaultEntry || busy) return
    if (!window.confirm(`Remove "${song.title}" from your Vault / Songlist?`)) return
    setBusy(true)

    if (activeVaultEntry.is_duplicate_extra) {
      const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', userId).maybeSingle()
      const prevDetails = freshProf?.details || {}
      const prevExtras = Array.isArray(prevDetails.extra_vault_songs) ? prevDetails.extra_vault_songs : []
      const nextExtras = prevExtras.filter(e => e.id !== activeVaultEntry.id)
      const { error } = await supabase
        .from('profiles')
        .update({ details: { ...prevDetails, extra_vault_songs: nextExtras } })
        .eq('id', userId)
      if (error) toast.error('Error removing song: ' + error.message)
      else {
        toast.success(`Removed "${song.title}" from Vault.`)
        notifySync()
        onClose()
      }
    } else {
      const { error } = await supabase.from('user_songs').delete().eq('id', activeVaultEntry.id)
      if (error) toast.error('Error removing song: ' + error.message)
      else {
        toast.success(`Removed "${song.title}" from Vault.`)
        notifySync()
        onClose()
      }
    }
    setBusy(false)
  }

  const hasAnyRemoveOption = isInVault || isInSideA || isInSideB

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[550] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-xs sm:max-w-sm bg-[#0b1020] border border-white/15 rounded-3xl overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.85)]"
      >
        {/* Song Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3 bg-black/40">
          <div className="min-w-0">
            <h4 className="text-base font-bold text-white leading-tight truncate">{song.title}</h4>
            <p className="text-[10px] font-bold uppercase tracking-widest text-white/45 truncate mt-0.5">
              {song.artist || 'Unknown Artist'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white/60 hover:text-white flex items-center justify-center text-xs flex-shrink-0"
          >
            ✕
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex justify-center">
            <div className="w-6 h-6 border-2 border-[#4f8cff]/30 border-t-[#4f8cff] rounded-full animate-spin" />
          </div>
        ) : (
          <div className="p-4 space-y-4">
            {/* 1. Add Song to Vault / Songlist */}
            <div>
              <span className="text-[9px] font-bold uppercase tracking-widest text-white/40 block mb-1.5 px-1">
                1. Vault / Songlist
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAddToVault('')}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-blue-600/20 border border-white/10 hover:border-blue-500/40 text-left flex items-center justify-between gap-2 transition-all disabled:opacity-40"
              >
                <span className="text-xs font-bold text-white flex items-center gap-2">
                  <span>🎒</span>
                  <span>Add Song to Vault / Songlist</span>
                </span>
                {isInVault && (
                  <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    In Vault
                  </span>
                )}
              </button>
            </div>

            {/* 2. Add Song to Setlist (A, B, or Both) */}
            <div>
              <span className="text-[9px] font-bold uppercase tracking-widest text-white/40 block mb-1.5 px-1">
                2. Add Song to Setlist
              </span>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAddToSetlist('A')}
                  className={`py-2.5 px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider border transition-all disabled:opacity-40 ${
                    isInSideA
                      ? 'bg-blue-600/25 text-blue-200 border-blue-400/50'
                      : 'bg-white/[0.05] hover:bg-blue-600/20 text-white border-white/10 hover:border-blue-500/40'
                  }`}
                >
                  Side A ({sideA.length}/7)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAddToSetlist('B')}
                  className={`py-2.5 px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider border transition-all disabled:opacity-40 ${
                    isInSideB
                      ? 'bg-cyan-600/25 text-cyan-200 border-cyan-400/50'
                      : 'bg-white/[0.05] hover:bg-cyan-600/20 text-white border-white/10 hover:border-cyan-500/40'
                  }`}
                >
                  Side B ({sideB.length}/7)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAddToSetlist('BOTH')}
                  className="py-2.5 px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider border bg-purple-600/20 hover:bg-purple-600/35 text-purple-200 border-purple-500/40 transition-all disabled:opacity-40"
                >
                  Both
                </button>
              </div>
            </div>

            {/* 3. Song Category (Blank/Default, Favorite, Sung, To Sing) */}
            <div>
              <span className="text-[9px] font-bold uppercase tracking-widest text-white/40 block mb-1.5 px-1">
                3. Song Category
              </span>
              <div className="grid grid-cols-2 gap-2">
                {SONG_CATEGORIES.map(cat => {
                  const isSelected = currentCategory !== null && (currentCategory === cat.id || (!currentCategory && cat.id === ''))
                  return (
                    <button
                      key={cat.label}
                      type="button"
                      disabled={busy}
                      onClick={() => handleSetCategory(cat.id)}
                      className={`py-2.5 px-3 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-400 shadow-[0_0_12px_rgba(37,99,235,0.4)]'
                          : 'bg-white/[0.04] hover:bg-white/[0.09] text-white/80 border-white/10'
                      }`}
                    >
                      <span>{cat.icon}</span>
                      <span>{cat.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4. Remove from Vault / Setlist (If applicable) */}
            {hasAnyRemoveOption && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <span className="text-[9px] font-bold uppercase tracking-widest text-red-400/80 block px-1">
                  4. Remove
                </span>
                {isInSideA && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveFromSetlist('A')}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-red-950/30 hover:bg-red-600/30 border border-red-500/30 text-red-300 text-xs font-bold text-left flex items-center justify-between transition-all disabled:opacity-40"
                  >
                    <span>🗑️ Remove from Setlist (Side A)</span>
                  </button>
                )}
                {isInSideB && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveFromSetlist('B')}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-red-950/30 hover:bg-red-600/30 border border-red-500/30 text-red-300 text-xs font-bold text-left flex items-center justify-between transition-all disabled:opacity-40"
                  >
                    <span>🗑️ Remove from Setlist (Side B)</span>
                  </button>
                )}
                {isInVault && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRemoveFromVault}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-red-950/40 hover:bg-red-600/40 border border-red-500/40 text-red-200 text-xs font-bold text-left flex items-center justify-between transition-all disabled:opacity-40"
                  >
                    <span>✕ Remove from Vault / Songlist</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
