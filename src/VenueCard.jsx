import React, { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import { getBlackHillsDate } from './utils'

export const EVENT_EMOJIS = {
  'Karaoke': '🎤',
  'Live Music': '🎵',
  'Trivia': '❓',
  'Open Mic': '🎸',
  'Comedy': '😂',
  'Drinks': '🍻',
  'Poker': '♠️',
  'Specials': '💲',
  'Featured': '⭐',
  'Community': '👥',
  'Ticketed': '🎫',
  'General': '❗',
}

const hasCustomImage = (url) => {
  if (!url) return false
  return url.startsWith('http') && !url.includes('dicebear') && !url.includes('shapes/svg')
}

const ACTIVE_VISIT_WINDOW_MS = 4 * 60 * 60 * 1000

function computeVenueStats(rows) {
  const cutoff = Date.now() - ACTIVE_VISIT_WINDOW_MS
  const activeUsers = new Set()
  let totalCount = 0
  for (const row of rows || []) {
    totalCount += 1
    const ts = row.created_at ? new Date(row.created_at).getTime() : 0
    if (ts && ts >= cutoff) {
      activeUsers.add(row.user_id || row.id || `anon-${totalCount}`)
    }
  }
  return { activeCount: activeUsers.size, totalCount }
}

function useLiveVenueStats(venueName) {
  const [stats, setStats] = useState({ activeCount: 0, totalCount: 0 })
  useEffect(() => {
    if (!venueName) return
    let mounted = true
    const fetchStats = async () => {
      const { data } = await supabase
        .from('venue_checkins')
        .select('id, user_id, created_at')
        .ilike('venue_name', String(venueName).trim())
      if (mounted) setStats(computeVenueStats(data || []))
    }
    fetchStats()
    const channel = supabase.channel(`public:venue_checkins:card:${venueName}`)
      .on('postgres', { event: 'INSERT', schema: 'public', table: 'venue_checkins' }, payload => {
        if (String(payload.new?.venue_name || '').trim().toLowerCase() === String(venueName).trim().toLowerCase()) {
          fetchStats()
        }
      })
      .on('postgres', { event: 'DELETE', schema: 'public', table: 'venue_checkins' }, () => {
        fetchStats()
      })
      .subscribe()
    return () => {
      mounted = false
      supabase.removeChannel(channel)
    }
  }, [venueName])
  return stats
}

const getVenueStatus = (venue) => {
  const now = getBlackHillsDate()
  const dayName = now.toLocaleDateString('en-US', { weekday: 'long' })
  const currentTime = now.getHours() * 100 + now.getMinutes()

  const checkActive = (current, open, close) => {
    if (close < open) return current >= open || current <= close
    return current >= open && current <= close
  }

  const hh = venue.happy_hour_schedule?.[dayName]
  if (hh?.isOpen && hh.open && hh.close) {
    const o = parseInt(hh.open.replace(':', '')), c = parseInt(hh.close.replace(':', ''))
    if (checkActive(currentTime, o, c)) return { label: 'HH', color: '#22d4c8', glow: 'rgba(34,212,200,0.6)' }
  }

  const op = venue.hours_of_operation?.[dayName]
  if (op?.isOpen && op.open && op.close) {
    const o = parseInt(op.open.replace(':', '')), c = parseInt(op.close.replace(':', ''))
    if (checkActive(currentTime, o, c)) return { label: 'Open', color: '#34d399', glow: 'rgba(52,211,153,0.6)' }
  }

  return { label: 'Closed', color: 'rgba(255,255,255,0.2)', glow: 'transparent' }
}

export default function VenueCard({
  venue,
  currentUser,
  activeCount: propActiveCount,
  totalCount: propTotalCount,
  liveCount: propLiveCount,
  onOpenVenue,
  onOpenEvent,
  onAdminEdit,
}) {
  const needsFallback = propActiveCount === undefined && propTotalCount === undefined && propLiveCount === undefined
  const fallbackStats = useLiveVenueStats(needsFallback ? venue.name : null)
  const activeCount = propActiveCount !== undefined ? propActiveCount : fallbackStats.activeCount
  const totalCount = propTotalCount !== undefined
    ? propTotalCount
    : propLiveCount !== undefined
      ? propLiveCount
      : fallbackStats.totalCount
  const status = getVenueStatus(venue)
  const hasBg = hasCustomImage(venue.profile_pic)
  const canManage = currentUser?.account_type === 'Admin' || Boolean(venue?.owner_id && currentUser?.id === venue.owner_id)

  return (
    <div
      className="venue-card w-full rounded-2xl overflow-hidden transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
      style={{
        background: 'rgba(255,255,255,0.035)',
        border: '1px solid rgba(255,255,255,0.08)',
        boxShadow: '0 4px 24px rgba(0,0,0,0.35)',
      }}
    >
      {/* Top section */}
      <div className="relative flex overflow-hidden" style={{ minHeight: 120 }}>

        {/* Background image or gradient */}
        {hasBg ? (
          <>
            <img
              src={venue.profile_pic} alt={venue.name} loading="lazy" decoding="async"
              className="absolute inset-0 w-full h-full object-cover opacity-30 transition-opacity duration-500 hover:opacity-40"
            />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(7,13,26,0.85) 0%, rgba(7,13,26,0.4) 100%)' }} />
          </>
        ) : (
          <div className="absolute inset-0 opacity-10" style={{ background: 'linear-gradient(135deg, #4f8cff 0%, #f5557a 100%)' }} />
        )}

        {/* Left pane: status + count */}
        <div className="relative z-10 flex flex-col justify-between px-4 py-4 w-[38%] border-r border-white/[0.06]">
          {/* Status pill */}
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{
                backgroundColor: status.color,
                boxShadow: `0 0 8px ${status.glow}`,
                animation: status.label === 'Open' || status.label === 'HH' ? 'pulse-soft 2s ease-in-out infinite' : 'none',
              }}
            />
            <span
              className="text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: status.color, fontFamily: 'Inter, sans-serif' }}
            >
              {status.label}
            </span>
          </div>

          {/* Visit counter: Active Now (4h) + All-Time Visits */}
          <div>
            <div className="flex items-baseline gap-1.5 leading-none mb-1">
              <span
                className="font-black leading-none"
                style={{
                  fontSize: 38,
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                  color: activeCount > 0 ? '#34d399' : 'rgba(255,255,255,0.88)',
                  textShadow: activeCount > 0 ? '0 0 18px rgba(52,211,153,0.45)' : 'none',
                }}
              >
                {activeCount}
              </span>
              {activeCount > 0 && (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0 mb-1"
                  style={{ boxShadow: '0 0 8px rgba(52,211,153,0.9)', animation: 'pulse-soft 1.8s ease-in-out infinite' }}
                />
              )}
            </div>
            <div
              className="text-[9px] font-bold uppercase tracking-wider"
              style={{
                fontFamily: 'Inter, sans-serif',
                color: activeCount > 0 ? 'rgba(52,211,153,0.9)' : 'rgba(255,255,255,0.45)',
              }}
            >
              Active Now
            </div>
            <div
              className="text-[9px] font-semibold uppercase tracking-wider text-white/30 mt-0.5"
              style={{ fontFamily: 'Inter, sans-serif' }}
            >
              {totalCount.toLocaleString()} All-Time
            </div>
          </div>
        </div>

        {/* Right pane: 7-day schedule */}
        <div className="relative z-10 flex items-center flex-1 px-3 gap-1 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          {(venue.schedule || []).map((slot, i) => (
            <button
              key={i}
              onClick={() => onOpenEvent(slot, venue)}
              className="flex flex-col items-center justify-center gap-1.5 py-2 px-2 rounded-xl transition-all duration-150 hover:bg-white/[0.08] active:scale-90 min-w-[44px] flex-shrink-0"
            >
              <span
                className="text-[9px] font-semibold uppercase tracking-wider text-white/35"
                style={{ fontFamily: 'Inter, sans-serif' }}
              >
                {slot.day}
              </span>
              <span className="text-xl leading-none">
                {slot.event
                  ? EVENT_EMOJIS[slot.event.event_type] || EVENT_EMOJIS['General']
                  : <span style={{ opacity: 0.18 }}>—</span>
                }
              </span>
            </button>
          ))}
        </div>

        {/* Admin / Venue Owner recurring tracker menu */}
        {canManage && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (onAdminEdit) onAdminEdit(venue)
              else if (onOpenEvent && venue.schedule?.[0]) onOpenEvent(venue.schedule[0], venue)
            }}
            title="Manage Recurring Events"
            className="absolute top-3 right-3 z-20 w-7 h-7 rounded-full flex items-center justify-center text-white/40 hover:text-white/80 hover:bg-white/[0.1] transition-all"
          >
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
              <circle cx={12} cy={5} r={1.5} /><circle cx={12} cy={12} r={1.5} /><circle cx={12} cy={19} r={1.5} />
            </svg>
          </button>
        )}
      </div>

      {/* Bottom bar */}
      <div
        className="flex items-center justify-between px-4 py-3"
        style={{ borderTop: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.2)' }}
      >
        <button
          onClick={() => onOpenVenue(venue)}
          className="text-sm font-semibold text-white/80 hover:text-white transition-colors truncate flex-1 text-left"
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        >
          {venue.name}
        </button>
        <span className="text-[10px] text-white/25 font-medium ml-3 flex-shrink-0" style={{ fontFamily: 'Inter, sans-serif' }}>
          {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </div>
  )
}
