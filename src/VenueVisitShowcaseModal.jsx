import { useEffect, useState, useMemo } from 'react'
import { supabase } from './supabaseClient'
import { EVENT_EMOJIS } from './VenueCard'
import {
  getBlackHillsDate,
  parseEventBlackHillsDate,
  doesEventOccurOnDate,
  isRecurringEvent,
  getEventCategory,
  getRecurringPattern,
  buildVenueRecurringSchedule
} from './utils'

const DAY_ORDER = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function formatTime12h(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return ''
  const [hStr, mStr] = hhmm.split(':')
  const h = parseInt(hStr, 10)
  if (Number.isNaN(h)) return hhmm
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${mStr || '00'} ${ampm}`
}

function isImageUrl(url) {
  if (!url || typeof url !== 'string') return false
  return /\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i.test(url.trim())
}

export default function VenueVisitShowcaseModal({
  venueName,
  visitResult,
  onClose,
  onOpenFullVenue
}) {
  const [venue, setVenue] = useState(null)
  const [events, setEvents] = useState([])
  const [visitorStats, setVisitorStats] = useState({ activeCount: 0, totalCount: 0 })
  const [loading, setLoading] = useState(true)
  const [activeSection, setActiveSection] = useState('events') // 'events' | 'menu' | 'info'

  useEffect(() => {
    if (!venueName) return
    let active = true

    async function loadShowcase() {
      setLoading(true)
      const cleanName = String(venueName).trim()
      const [{ data: pageRow }, { data: evRows }, { data: checkinRows }] = await Promise.all([
        supabase
          .from('pages')
          .select('*')
          .ilike('name', cleanName)
          .limit(1)
          .maybeSingle(),
        supabase
          .from('events')
          .select('*')
          .ilike('venue', cleanName)
          .eq('status', 'approved'),
        supabase
          .from('venue_checkins')
          .select('id, user_id, created_at')
          .ilike('venue_name', cleanName)
      ])

      if (!active) return
      const cutoff = Date.now() - 4 * 60 * 60 * 1000
      const activeSet = new Set()
      ;(checkinRows || []).forEach((row, idx) => {
        const ts = row.created_at ? new Date(row.created_at).getTime() : 0
        if (ts && ts >= cutoff) activeSet.add(row.user_id || row.id || `anon-${idx}`)
      })
      setVisitorStats({ activeCount: activeSet.size, totalCount: (checkinRows || []).length })
      setVenue(pageRow || { name: cleanName })
      setEvents(evRows || [])
      setLoading(false)
    }

    loadShowcase()
    return () => { active = false }
  }, [venueName])

  const todayBh = useMemo(() => getBlackHillsDate(), [])
  const todayDayName = DAY_ORDER[todayBh.getDay()]

  const todaysEvents = useMemo(() => {
    return (events || []).filter(e => doesEventOccurOnDate(e, todayBh))
  }, [events, todayBh])

  const upcomingEvents = useMemo(() => {
    const startOfToday = new Date(todayBh)
    startOfToday.setHours(0, 0, 0, 0)
    return (events || [])
      .filter(e => isRecurringEvent(e) || parseEventBlackHillsDate(e.event_date) >= startOfToday)
      .sort((a, b) => {
        const aToday = doesEventOccurOnDate(a, todayBh) ? 0 : 1
        const bToday = doesEventOccurOnDate(b, todayBh) ? 0 : 1
        if (aToday !== bToday) return aToday - bToday
        const aRec = isRecurringEvent(a) ? 0 : 1
        const bRec = isRecurringEvent(b) ? 0 : 1
        if (aRec !== bRec) return aRec - bRec
        return parseEventBlackHillsDate(a.event_date) - parseEventBlackHillsDate(b.event_date)
      })
  }, [events, todayBh])

  const weeklySchedule = useMemo(() => {
    if (!venue) return []
    return buildVenueRecurringSchedule(venue, events, todayBh)
  }, [venue, events, todayBh])

  if (!venueName) return null

  const displayName = venue?.name || venueName
  const menuUrl = venue?.menu_url || venue?.details?.menu_url || ''
  const hours = venue?.hours_of_operation || {}
  const happyHour = venue?.happy_hour_schedule || {}
  const popularSongs = Array.isArray(venue?.popular_songs) ? venue.popular_songs.filter(Boolean) : []
  const tags = Array.isArray(venue?.tags) ? venue.tags.filter(Boolean) : []
  const todayHours = hours?.[todayDayName]
  const todayHappyHour = happyHour?.[todayDayName]

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[260] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4 animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] bg-[#080e1d] border-2 border-cyan-500/40 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(34,212,200,0.22)] flex flex-col"
      >
        {/* Top Venue Banner Header */}
        <div className="relative bg-gradient-to-br from-blue-900/50 via-[#0b152b] to-purple-900/40 p-5 border-b border-white/10">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Venue Showcase"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-black/50 hover:bg-black/80 text-gray-300 hover:text-white flex items-center justify-center border border-white/15 transition-colors"
          >
            ✕
          </button>

          <div className="flex items-center gap-3.5 pr-10">
            <img
              src={venue?.profile_pic || `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(displayName)}`}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border-2 border-cyan-400/50 bg-black flex-shrink-0 shadow-lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[9px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/35">
                  📍 Venue Check-In
                </span>
                {venue?.cost && (
                  <span className="text-[9px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    {venue.cost}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                    visitorStats.activeCount > 0
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                      : 'bg-white/10 text-gray-300 border-white/15'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      visitorStats.activeCount > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-gray-400'
                    }`}
                  />
                  <span>{visitorStats.activeCount} Active</span>
                  <span className="text-white/35">·</span>
                  <span className="text-gray-300">{visitorStats.totalCount.toLocaleString()} Visits</span>
                </span>
              </div>
              <h2 className="text-3xl font-['Bebas_Neue'] text-white tracking-wider leading-tight mt-1 truncate">
                {displayName}
              </h2>
              {venue?.address && (
                <p className="text-xs text-gray-300 truncate">{venue.address}</p>
              )}
            </div>
          </div>

          {/* Check-In Reward / 4-Hour Cooldown Confirmation Banner */}
          {visitResult && (
            <div
              className={`mt-4 rounded-2xl p-3.5 border text-left ${
                visitResult.bonusApplied
                  ? 'bg-emerald-950/50 border-emerald-400/45 shadow-[0_0_20px_rgba(16,185,129,0.2)]'
                  : 'bg-blue-950/50 border-blue-400/35'
              }`}
            >
              {visitResult.bonusApplied ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-300 uppercase tracking-wider">
                      {visitResult.isFirstDiscovery ? '🎉 New Venue Discovery!' : '✅ Venue Visit Checked In!'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 font-extrabold text-xs">
                      +{visitResult.visitPoints} L$
                    </span>
                  </div>
                  {visitResult.autoPosted && (
                    <p className="text-[11px] text-emerald-100/90">
                      📣 Shared to your status &amp; Public Feed: <strong>&ldquo;{visitResult.statusPostText}&rdquo;</strong>
                    </p>
                  )}
                  {visitResult.leveledUp && (
                    <p className="text-[11px] text-amber-300 font-bold">
                      ⭐ Level Up! You reached Lvl {visitResult.nextLevel}!
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-cyan-200 uppercase tracking-wider">
                      📍 Welcome to {displayName}!
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-gray-200">
                      4h Bonus Cooldown
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-100/80 leading-relaxed">
                    Venue Visit L$ bonuses apply once every 4 hours across Flyers, Receipts &amp; Map. Next Venue Visit bonus available in <strong>{visitResult.remainingText || '4h'}</strong>.
                  </p>
                  {visitResult.autoPosted && (
                    <p className="text-[11px] text-cyan-200">
                      📣 Posted to your status &amp; Public Feed: <strong>&ldquo;{visitResult.statusPostText}&rdquo;</strong>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Simple Section Tabs: Events | Menus & Specials | Venue Info */}
        <div className="px-4 pt-3 pb-2 bg-black/40 border-b border-white/[0.07]">
          <div className="grid grid-cols-3 gap-1.5 bg-white/[0.04] p-1 rounded-2xl border border-white/[0.07]">
            {[
              { id: 'events', label: `Events (${upcomingEvents.length})`, icon: '🎉' },
              { id: 'menu', label: 'Menu & Specials', icon: '🍔' },
              { id: 'info', label: 'Hours & Info', icon: 'ℹ️' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`py-2 px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
                  activeSection === tab.id
                    ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <span>{tab.icon}</span>
                <span className="truncate">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Showcase Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2">
              <div className="w-8 h-8 border-4 border-cyan-400 border-t-transparent rounded-full animate-spin" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-300">
                Loading Venue Details…
              </p>
            </div>
          ) : (
            <>
              {/* ── EVENTS TAB ── */}
              {activeSection === 'events' && (
                <div className="space-y-4">
                  {/* Happening Today Highlight */}
                  {todaysEvents.length > 0 && (
                    <div className="bg-pink-950/30 border border-pink-500/45 rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-pink-400 animate-ping" />
                        <h3 className="text-xs font-extrabold uppercase tracking-widest text-pink-300">
                          Happening Today ({todayDayName})
                        </h3>
                      </div>
                      {todaysEvents.map(ev => (
                        <div key={ev.id} className="bg-black/50 border border-pink-500/25 rounded-xl p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-white flex items-center gap-2">
                              <span>{EVENT_EMOJIS[ev.event_type] || '🎉'}</span>
                              <span>{ev.title}</span>
                            </span>
                            <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-200">
                              {ev.event_type || 'Event'}
                            </span>
                          </div>
                          {ev.entertainer && (
                            <p className="text-[11px] text-cyan-300 mt-1">🎤 Host / Act: {ev.entertainer}</p>
                          )}
                          {ev.description && (
                            <p className="text-xs text-gray-300 mt-1 leading-relaxed no-text-outline">{ev.description}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Full Venue Lineup (Recurring + Upcoming) */}
                  <div className="space-y-2">
                    <h3 className="text-[10px] font-bold uppercase tracking-widest text-gray-400 px-1">
                      All Scheduled Events &amp; Weekly Lineup
                    </h3>
                    {upcomingEvents.length === 0 ? (
                      <div className="bg-white/[0.03] border border-dashed border-white/10 rounded-2xl p-6 text-center">
                        <p className="text-xs text-gray-400">No upcoming events posted for {displayName} yet.</p>
                      </div>
                    ) : (
                      upcomingEvents.map(ev => {
                        const eDate = parseEventBlackHillsDate(ev.event_date)
                        const cat = getEventCategory(ev)
                        const pat = getRecurringPattern(ev)
                        const isToday = doesEventOccurOnDate(ev, todayBh)
                        const weekday = eDate.toLocaleDateString('en-US', { weekday: 'long' })
                        const timeLabel = eDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

                        return (
                          <div
                            key={ev.id}
                            className={`rounded-2xl p-3.5 border ${
                              isToday
                                ? 'bg-pink-500/10 border-pink-500/35'
                                : 'bg-white/[0.03] border-white/[0.08]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-2xl flex-shrink-0">{EVENT_EMOJIS[ev.event_type] || '🗓️'}</span>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-white truncate">{ev.title}</p>
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 mt-0.5">
                                    {cat === 'Recurring' ? `Every ${weekday}` : eDate.toLocaleDateString()} • {timeLabel}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`text-[8px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full flex-shrink-0 border ${
                                  isToday
                                    ? 'bg-pink-500/25 text-pink-200 border-pink-400/40'
                                    : cat === 'Recurring'
                                      ? 'bg-purple-500/20 text-purple-200 border-purple-400/35'
                                      : 'bg-blue-500/20 text-blue-200 border-blue-400/35'
                                }`}
                              >
                                {isToday ? 'TODAY' : cat === 'Recurring' ? pat : cat}
                              </span>
                            </div>
                            {ev.description && (
                              <p className="text-xs text-gray-300 mt-2 leading-relaxed no-text-outline">{ev.description}</p>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>

                  {/* Compact 7-Day Recurring Strip */}
                  {weeklySchedule.some(s => s.event) && (
                    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-3.5">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-purple-300 mb-2">
                        🔁 7-Day Recurring Snapshot
                      </p>
                      <div className="grid grid-cols-7 gap-1">
                        {weeklySchedule.map((slot, idx) => (
                          <div
                            key={idx}
                            className={`rounded-xl p-1.5 text-center border ${
                              slot.event
                                ? 'bg-purple-500/15 border-purple-400/35'
                                : 'bg-black/30 border-white/[0.05] opacity-45'
                            }`}
                          >
                            <span className="block text-[9px] font-bold uppercase text-gray-300">{slot.day}</span>
                            <span className="text-base block mt-0.5">
                              {slot.event ? (EVENT_EMOJIS[slot.event.event_type] || '🎉') : '·'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── MENU & SPECIALS TAB ── */}
              {activeSection === 'menu' && (
                <div className="space-y-4">
                  {/* Menu Link / Image */}
                  <div className="bg-white/[0.04] border border-cyan-500/30 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-widest text-cyan-300">
                        🍔 Food &amp; Drink Menu
                      </h3>
                      {venue?.cost && (
                        <span className="text-xs font-bold text-emerald-300">Price Tier: {venue.cost}</span>
                      )}
                    </div>

                    {menuUrl ? (
                      <div className="space-y-3">
                        {isImageUrl(menuUrl) && (
                          <img
                            src={menuUrl}
                            alt={`${displayName} Menu`}
                            className="w-full rounded-xl border border-white/15 object-contain max-h-72 bg-black/50"
                          />
                        )}
                        <a
                          href={menuUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-extrabold uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg transition-all"
                        >
                          <span>📖</span>
                          <span>Open Official Menu</span>
                        </a>
                      </div>
                    ) : (
                      <p className="text-xs text-gray-400 italic">
                        No digital menu link has been uploaded for {displayName} yet. Ask your bartender or server for tonight&apos;s menu!
                      </p>
                    )}
                  </div>

                  {/* Happy Hour Schedule */}
                  <div className="bg-white/[0.03] border border-emerald-500/25 rounded-2xl p-4 space-y-2.5">
                    <h3 className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">
                      🍻 Happy Hour Schedule
                    </h3>
                    {happyHour && Object.keys(happyHour).length > 0 ? (
                      <div className="space-y-1.5">
                        {Object.entries(happyHour).map(([day, slot]) => {
                          const isToday = day.toLowerCase() === todayDayName.toLowerCase()
                          return (
                            <div
                              key={day}
                              className={`flex justify-between items-center text-xs px-2.5 py-1.5 rounded-lg ${
                                isToday ? 'bg-emerald-500/15 border border-emerald-400/35 font-bold' : ''
                              }`}
                            >
                              <span className={isToday ? 'text-emerald-200' : 'text-gray-400'}>
                                {day} {isToday ? '(Today)' : ''}
                              </span>
                              <span className={slot?.isOpen === false ? 'text-gray-500' : 'text-emerald-300'}>
                                {slot?.isOpen === false
                                  ? 'None'
                                  : `${formatTime12h(slot?.open)} – ${formatTime12h(slot?.close)}`}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-gray-400 italic">Happy hour times not listed yet.</p>
                    )}
                  </div>

                  {/* Popular House Songs */}
                  {popularSongs.length > 0 && (
                    <div className="bg-white/[0.03] border border-purple-500/25 rounded-2xl p-4 space-y-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-widest text-purple-300">
                        🎤 Crowd Favorite Songs Here
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {popularSongs.map((song, i) => (
                          <span
                            key={i}
                            className="px-3 py-1 rounded-full text-xs bg-purple-500/15 border border-purple-400/30 text-purple-100"
                          >
                            🎵 {song}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── HOURS & VENUE INFO TAB ── */}
              {activeSection === 'info' && (
                <div className="space-y-4">
                  {/* Today's Quick Summary */}
                  {(todayHours || todayHappyHour) && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-3">
                        <span className="block text-[9px] font-bold uppercase tracking-widest text-blue-300">
                          Today&apos;s Hours
                        </span>
                        <span className="text-xs font-bold text-white mt-1 block">
                          {todayHours
                            ? todayHours.isOpen === false
                              ? 'Closed Today'
                              : `${formatTime12h(todayHours.open)} – ${formatTime12h(todayHours.close)}`
                            : 'See Schedule'}
                        </span>
                      </div>
                      <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-3">
                        <span className="block text-[9px] font-bold uppercase tracking-widest text-emerald-300">
                          Today&apos;s Happy Hour
                        </span>
                        <span className="text-xs font-bold text-emerald-200 mt-1 block">
                          {todayHappyHour
                            ? todayHappyHour.isOpen === false
                              ? 'None Today'
                              : `${formatTime12h(todayHappyHour.open)} – ${formatTime12h(todayHappyHour.close)}`
                            : 'Not Listed'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Contact & Directions */}
                  <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4 space-y-2.5 text-xs">
                    <h3 className="text-[10px] font-extrabold uppercase tracking-widest text-blue-300">
                      Location &amp; Contact
                    </h3>
                    {venue?.address && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-300">📍 {venue.address}</span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${displayName} ${venue.address}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-blue-500/20 border border-blue-400/35 text-blue-200 text-[10px] font-bold uppercase tracking-wider flex-shrink-0"
                        >
                          Directions
                        </a>
                      </div>
                    )}
                    {venue?.phone && (
                      <div>
                        <a href={`tel:${venue.phone}`} className="text-cyan-300 hover:underline font-semibold">
                          📞 {venue.phone}
                        </a>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {venue?.website && (
                        <a href={venue.website} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-400/30 text-blue-200 font-bold text-[10px] uppercase tracking-wider">
                          🌐 Website
                        </a>
                      )}
                      {venue?.facebook && (
                        <a href={venue.facebook} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-400/30 text-blue-200 font-bold text-[10px] uppercase tracking-wider">
                          Facebook
                        </a>
                      )}
                      {venue?.ig && (
                        <a href={venue.ig} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-xl bg-pink-500/15 border border-pink-400/30 text-pink-200 font-bold text-[10px] uppercase tracking-wider">
                          Instagram
                        </a>
                      )}
                      {venue?.tiktok && (
                        <a href={venue.tiktok} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-gray-200 font-bold text-[10px] uppercase tracking-wider">
                          TikTok
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Weekly Hours */}
                  {hours && Object.keys(hours).length > 0 && (
                    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4 space-y-1.5">
                      <h3 className="text-[10px] font-extrabold uppercase tracking-widest text-blue-300 mb-2">
                        Hours of Operation
                      </h3>
                      {Object.entries(hours).map(([day, slot]) => {
                        const isToday = day.toLowerCase() === todayDayName.toLowerCase()
                        return (
                          <div
                            key={day}
                            className={`flex justify-between text-xs px-2 py-1 rounded-lg ${
                              isToday ? 'bg-blue-500/15 text-white font-bold' : 'text-gray-300'
                            }`}
                          >
                            <span>{day}</span>
                            <span>
                              {slot?.isOpen === false
                                ? 'Closed'
                                : `${formatTime12h(slot?.open)} – ${formatTime12h(slot?.close)}`}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Vibe Tags */}
                  {tags.length > 0 && (
                    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4">
                      <h3 className="text-[10px] font-extrabold uppercase tracking-widest text-blue-300 mb-2">
                        Venue Vibe
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map(t => (
                          <span
                            key={t}
                            className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/[0.06] border border-white/10 text-gray-200"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-white/10 bg-black/50 flex gap-2.5">
          {onOpenFullVenue && (
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenFullVenue(displayName)
              }}
              className="flex-1 py-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white text-xs font-bold uppercase tracking-widest transition-colors"
            >
              Full Venue Page
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-extrabold uppercase tracking-widest shadow-lg transition-all"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
