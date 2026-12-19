import { useState, useEffect, lazy, Suspense } from 'react'
import { supabase } from './supabaseClient'
import Setlist from './Setlist'
import Repertoire from './Repertoire'
import ProfileVenue from './ProfileVenue'
import ProfileHost from './ProfileHost'
import ProfilePerformer from './ProfilePerformer'
import { GRADIENTS } from './themeConstants'
import { toast } from './GlobalToast'
import ReportModal from './ReportModal'
import {
  awardLifestylePoints,
  getUserLevelInfo,
  getUserPrivacySettings,
  getBlockedUserIdsSet,
  blockUserOnProfile,
  unblockUserOnProfile
} from './utils'

const SongBook = lazy(() => import('./Songbook'))

const Linkify = ({ text }) => {
    if (!text) return null;
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);

    return (
        <>
            {parts.map((part, i) => {
                if (part.match(urlRegex)) {
                    return (
                        <a 
                            key={i} 
                            href={part} 
                            target="_blank" 
                            rel="noopener noreferrer" 
                            className="text-blue-400 hover:text-blue-300 underline underline-offset-2 break-all"
                            onClick={(e) => e.stopPropagation()} 
                        >
                            {part}
                        </a>
                    );
                }
                return part;
            })}
        </>
    );
};

export default function PublicProfile({ entity, onClose, currentUser, onViewEntity }) {
  const [followersCount, setFollowersCount] = useState(0)
  const [isConnection, setIsConnection] = useState(false) 
  const [isLoading, setIsLoading] = useState(true)
  const [currentSlide, setCurrentSlide] = useState(0)
  const [recentPost, setRecentPost] = useState(null)
  const [setlistTrigger, setSetlistTrigger] = useState(0)
  const [showReportModal, setShowReportModal] = useState(false)
  const [isBlocked, setIsBlocked] = useState(() => !('page_type' in entity) && getBlockedUserIdsSet(currentUser).has(String(entity.id)))

  const isPage = 'page_type' in entity
  const isSelf = !isPage && String(entity.id) === String(currentUser?.id)
  const isViewerAdmin = currentUser?.account_type === 'Admin'
  const entityPrivacy = !isPage ? getUserPrivacySettings(entity) : { private_profile: false, hide_full_name: false, hide_checkin_status: false }
  const isPrivateRestricted = !isPage && !isSelf && !isViewerAdmin && entityPrivacy.private_profile && !isConnection

  useEffect(() => {
    if (!isPage) {
      setIsBlocked(getBlockedUserIdsSet(currentUser).has(String(entity.id)))
    }
  }, [entity.id, currentUser, isPage])

  const handleToggleBlock = async () => {
    if (isPage || isSelf) return
    if (isBlocked) {
      const res = await unblockUserOnProfile(supabase, currentUser, entity.id)
      if (res.ok) {
        setIsBlocked(false)
        toast.success(`Unblocked ${entity.username || 'user'}.`)
      } else {
        toast.error(res.message || 'Could not unblock user.')
      }
      return
    }
    if (!window.confirm(`Block ${entity.username || 'this user'}? Their posts, comments, and profile will be hidden from you.`)) return
    const res = await blockUserOnProfile(supabase, currentUser, { id: entity.id, username: entity.username })
    if (res.ok) {
      setIsBlocked(true)
      setIsConnection(false)
      toast.success(`Blocked ${entity.username || 'user'}.`)
    } else {
      toast.error(res.message || 'Could not block user.')
    }
  }

  const dynamicPrimary = entity.primary_color || (isPage ? '#00f5ff' : '#3b82f6')
  const dynamicSecondary = entity.secondary_color || (isPage ? '#b347ff' : '#9333ea')
  const dynamicAccent = entity.accent_color || (isPage ? '#ff2d78' : '#10b981')

  const showKaraokeFeatures = !isPage && ['Regular', 'Singer', 'Host', 'Admin'].includes(entity.account_type)

  useEffect(() => {
    async function fetchProfileData() {
      if (isPage) {
        const { count } = await supabase.from('connections')
          .select('*', { count: 'exact', head: true })
          .eq('target_id', entity.id)
          .eq('connection_type', 'following')
        setFollowersCount(count || 0)
      } else {
        const { data: connections } = await supabase.from('connections')
          .select('follower_id, target_id')
          .or(`target_id.eq.${entity.id},follower_id.eq.${entity.id}`)
          .eq('connection_type', 'friend')
        const uniqueFriends = new Set()
        connections?.forEach(c => {
            if (c.follower_id !== entity.id) uniqueFriends.add(c.follower_id)
            if (c.target_id !== entity.id) uniqueFriends.add(c.target_id)
        })
        setFollowersCount(uniqueFriends.size)
      }

      const { data: existingConnection } = await supabase.from('connections')
        .select('id, connection_type')
        .eq('follower_id', currentUser.id)
        .eq('target_id', entity.id)
        .maybeSingle()

      setIsConnection(!!existingConnection)

      if (!isPage) {
          const { data: posts } = await supabase.from('posts')
            .select('*')
            .eq('author_id', entity.id)
            .order('created_at', { ascending: false })
            .limit(1)
          
          if (posts && posts.length > 0) setRecentPost(posts[0])
      }
      setIsLoading(false)
    }
    fetchProfileData()
  }, [entity.id, currentUser.id, isPage])

  useEffect(() => {
    if (entity?.slideshow_urls && entity.slideshow_urls.length > 1) {
      const timer = setInterval(() => setCurrentSlide((prev) => (prev + 1) % entity.slideshow_urls.length), 5000)
      return () => clearInterval(timer)
    }
  }, [entity?.slideshow_urls])

  const handleConnectionToggle = async () => {
      const statusType = isPage ? 'following' : 'friend'
      
      if (isConnection) {
          const { error } = await supabase.from('connections').delete()
              .eq('follower_id', currentUser.id)
              .eq('target_id', entity.id)
          
          if (error) {
              toast.error("Network error: " + error.message)
              return
          }

          setFollowersCount(prev => Math.max(0, prev - 1))
          setIsConnection(false)
      } else {
          const { error } = await supabase.from('connections').insert({
              follower_id: currentUser.id,
              target_id: entity.id,
              connection_type: statusType
          })
          
          if (error) {
              toast.error("Network error: " + error.message)
              return
          }

          if (isPage) {
              await supabase.rpc('trigger_reward', { target_user_id: currentUser.id, action_slug: 'follow_venue' })
          } else {
              // Award +40 L$ per Friend Connection (guarded per friend so unfriending/refriending cannot be farmed)
              await awardLifestylePoints(supabase, currentUser.id, 40, {
                  title: 'New Friend Connection!',
                  guardKey: `friend_${entity.id}`
              })
          }
          setFollowersCount(prev => prev + 1)
          setIsConnection(true)
      }
  }

  if (isLoading) return <div className="p-10 text-center text-blue-400 font-bold uppercase tracking-widest animate-pulse">Decrypting Identity...</div>

  const gradientClass = entity.bg_gradient ? GRADIENTS[entity.bg_gradient] : GRADIENTS['deep-space']

  return (
    <>
      {entity.slideshow_urls && entity.slideshow_urls.length > 0 ? (
          <>
            {entity.slideshow_urls.map((url, idx) => (
               <img 
                   key={idx} 
                   src={url} 
                   alt="Slideshow" 
                   referrerPolicy="no-referrer" 
                   // Changed opacity-30 to opacity-100
                   className={`fixed inset-0 w-full h-full object-cover transition-opacity duration-1000 ease-in-out pointer-events-none ${idx === currentSlide ? 'opacity-100 z-0' : 'opacity-0 -z-10'}`} 
               />
            ))}
            {/* Added a subtle top/bottom ambient shadow to ensure UI elements stay legible over full-brightness photos */}
            <div className="fixed inset-0 z-0 pointer-events-none bg-gradient-to-b from-[#090812]/80 via-transparent to-[#090812]/90" />
          </>
      ) : (
          <div className={`fixed inset-0 z-0 pointer-events-none ${gradientClass} transition-colors duration-1000`}></div>
      )}
      
      <div className="max-w-2xl mx-auto p-4 animate-fade-in relative z-10 pb-32">
        <button onClick={onClose} className="mb-4 bg-gray-900/80 border border-gray-700 text-gray-400 px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest hover:text-white transition-colors backdrop-blur-sm">
            ← Back to Directory
        </button>

        <div className="rounded-3xl p-8 flex flex-col items-center text-center relative overflow-hidden mb-8 border-2 shadow-2xl transition-all duration-500" style={{ backgroundColor: '#090812', borderColor: dynamicPrimary, boxShadow: `0 0 40px ${dynamicPrimary}44, inset 0 0 30px ${dynamicPrimary}44` }}>
            <div className="relative inline-block z-10">
              <img src={entity.profile_pic || `https://api.dicebear.com/7.x/bottts/svg?seed=${entity.name || entity.username}`} decoding="async" className="w-36 h-36 rounded-full border-4 bg-black object-cover relative z-10 shadow-2xl" style={{ borderColor: dynamicPrimary, boxShadow: `0 0 25px ${dynamicPrimary}88` }} alt="Profile" referrerPolicy="no-referrer" onError={(e) => { e.target.onerror = null; e.target.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${entity.name || entity.username}` }} />
              {!isPage && (() => {
                const { level: userLevel, lifetimeXp, nextLevelXp } = getUserLevelInfo(entity)
                return (
                  <span
                    title={`${lifetimeXp.toLocaleString()} / ${nextLevelXp.toLocaleString()} L$ XP`}
                    className="absolute top-1 -right-8 px-2.5 py-0.5 rounded-full text-xs font-extrabold tracking-wide text-amber-200 border border-amber-400/60 shadow-[0_2px_12px_rgba(245,197,66,0.45)] z-20 whitespace-nowrap"
                    style={{ background: 'linear-gradient(135deg, #1b2238, #0c1224)' }}
                  >
                    Lvl {userLevel}
                  </span>
                )
              })()}
            </div>
            
            <h2 className="text-5xl font-['Bebas_Neue'] tracking-wider mt-6 z-10 text-white relative" style={{ textShadow: `0 0 15px ${dynamicPrimary}, 0 0 30px ${dynamicPrimary}` }}>
                {entity.name || entity.username}
            </h2>

            <div className="bg-black/50 border border-white/10 px-4 py-1 rounded-full relative z-10 backdrop-blur-md mt-2 mb-4">
                <span className="text-[10px] font-bold text-gray-300 uppercase tracking-widest">{isPage ? 'Venue' : entity.account_type + ' Account'}</span>
            </div>

            {!isPage && recentPost && !isPrivateRestricted && !isBlocked && (
                <div className="bg-black/50 border border-white/10 px-4 py-3 rounded-xl w-full max-w-sm relative z-10 backdrop-blur-md mb-6 no-text-outline">
                    <p className="text-gray-200 text-xs italic font-medium break-words">"<Linkify text={recentPost.content} />"</p>
                </div>
            )}

            <div className="flex gap-6 mt-2 relative z-10">
                <div className="text-center">
                    <span className="block text-2xl font-['Bebas_Neue'] text-white" style={{ textShadow: `0 0 10px ${dynamicPrimary}` }}>{followersCount}</span>
                    <span className="text-[10px] text-gray-300 uppercase tracking-widest font-bold">{isPage ? 'Followers' : 'Friends'}</span>
                </div>
                {!isPage && (
                    <>
                        <div className="text-center">
                            <span className="block text-2xl font-['Bebas_Neue'] text-white" style={{ textShadow: `0 0 10px ${dynamicSecondary}` }}>{entity.lifestyle_points || 0}</span>
                            <span className="text-[10px] text-gray-300 uppercase tracking-widest font-bold">Life Pts</span>
                        </div>
                        <div className="text-center">
                            <span className="block text-2xl font-['Bebas_Neue'] text-white" style={{ textShadow: `0 0 10px ${dynamicAccent}` }}>{entity.league_all_time || 0}</span>
                            <span className="text-[10px] text-gray-300 uppercase tracking-widest font-bold">League</span>
                        </div>
                    </>
                )}
            </div>

            {!isBlocked && (
              <button onClick={handleConnectionToggle} className="mt-8 px-8 py-3 rounded-full text-xs font-bold uppercase tracking-widest text-white transition-all relative z-10 shadow-lg" style={{ background: isConnection ? 'transparent' : `linear-gradient(135deg, ${dynamicPrimary}, ${dynamicSecondary})`, border: isConnection ? `2px solid ${dynamicPrimary}` : 'none' }}>
                  {isConnection ? (isPage ? 'Unfollow' : 'Remove Friend') : (isPage ? 'Follow Venue' : 'Connect')}
              </button>
            )}

            {!isPage && !isSelf && (
              <div className="mt-4 flex items-center justify-center gap-2 relative z-10">
                <button
                  type="button"
                  onClick={() => setShowReportModal(true)}
                  className="px-3.5 py-1.5 rounded-full bg-black/50 hover:bg-red-950/50 border border-white/15 hover:border-red-500/40 text-[10px] font-bold uppercase tracking-widest text-gray-300 hover:text-red-300 transition-colors"
                >
                  🚩 Report
                </button>
                <button
                  type="button"
                  onClick={handleToggleBlock}
                  className={`px-3.5 py-1.5 rounded-full border text-[10px] font-bold uppercase tracking-widest transition-colors ${
                    isBlocked
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white'
                      : 'bg-black/50 hover:bg-red-950/50 border-white/15 hover:border-red-500/40 text-gray-300 hover:text-red-300'
                  }`}
                >
                  {isBlocked ? '✓ Unblock User' : '🚫 Block User'}
                </button>
              </div>
            )}
        </div>

        {isBlocked ? (
            <div className="bg-[#090812] border border-red-500/35 rounded-3xl p-8 text-center space-y-3 mb-8">
                <span className="text-4xl block">🚫</span>
                <h3 className="text-2xl font-['Bebas_Neue'] text-white tracking-widest">User Blocked</h3>
                <p className="text-xs text-gray-400 max-w-sm mx-auto">
                    You have blocked {entity.username}. Their posts, comments, and profile details are hidden from you.
                </p>
            </div>
        ) : isPrivateRestricted ? (
            <div className="bg-[#090812] border border-blue-500/30 rounded-3xl p-8 text-center space-y-3 mb-8">
                <span className="text-4xl block">🔒</span>
                <h3 className="text-2xl font-['Bebas_Neue'] text-white tracking-widest">Private Profile</h3>
                <p className="text-xs text-gray-400 max-w-sm mx-auto">
                    {entity.username} has set their profile to Private. Connect as friends to view their status, setlists, and songbook.
                </p>
            </div>
        ) : (
        <>
        {!isPage && (
            <div className="space-y-6 mb-8">
                <div className="bg-[#090812] border-2 border-gray-800 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-400 to-cyan-400"></div>
                    <h3 className="text-3xl font-['Bebas_Neue'] tracking-widest text-white mb-6">Vibe Check</h3>
                    <div className="grid grid-cols-2 gap-4 relative z-10">
                        <div className="bg-black/50 border border-gray-800 rounded-xl p-4">
                            <span className="text-[9px] text-gray-500 font-bold uppercase tracking-widest block mb-1">Full Name</span>
                            <p className="text-sm text-white">
                                {entityPrivacy.hide_full_name && !isSelf && !isViewerAdmin
                                    ? <span className="text-gray-500 italic">Hidden by user</span>
                                    : (entity.full_name || 'Not provided')}
                            </p>
                        </div>
                        <div className="bg-black/50 border border-gray-800 rounded-xl p-4">
                            <span className="text-[9px] text-gray-500 font-bold uppercase tracking-widest block mb-1">Current Check-In</span>
                            {entityPrivacy.hide_checkin_status && !isSelf && !isViewerAdmin ? (
                                <p className="text-sm text-gray-500 italic">Private</p>
                            ) : entity.details?.last_venue_visited && entity.details?.last_venue_visited_at && (Date.now() - new Date(entity.details.last_venue_visited_at).getTime() < 4 * 60 * 60 * 1000) ? (
                                <p className="text-sm text-cyan-300 font-semibold">📍 {entity.details.last_venue_visited}</p>
                            ) : (
                                <p className="text-sm text-gray-500 italic">Not checked in anywhere.</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        )}

        {/* 🟢 DYNAMIC ROLE PROFILES */}
        {entity.account_type === 'Venue' || (isPage && (!entity.page_type || entity.page_type === 'Venue')) ? (
            <div className="mt-6">
                <ProfileVenue
                    profile={entity}
                    currentUser={currentUser}
                    isOwner={currentUser?.account_type === 'Admin' || Boolean(entity.owner_id && currentUser?.id === entity.owner_id)}
                    onViewEntity={onViewEntity}
                />
            </div>
        ) : entity.account_type === 'Performer' || (isPage && entity.page_type === 'Performer') ? (
            <div className="mt-6">
                <ProfilePerformer profile={entity} isOwner={false} onViewEntity={onViewEntity} />
            </div>
        ) : entity.account_type === 'Host' || (isPage && entity.page_type === 'Host') ? (
            <div className="mt-6">
                <ProfileHost profile={entity} isOwner={false} onViewEntity={onViewEntity} />
            </div>
        ) : (
            <>
                {/* KARAOKE FEATURES (Regular & Singer Only) */}
                {showKaraokeFeatures && (
                    <div className="mt-6 animate-fade-in space-y-6">
                        <Setlist session={{ user: { id: entity.id } }} isOwner={false} />
                        <div className="bg-[#090812] border-2 border-green-500/30 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-green-400 to-emerald-400"></div>
                            <SongBook currentUser={currentUser} profileUser={entity} isOwnProfile={false} embedded={true} />
                        </div>
                        <Repertoire userId={entity.id} isOwner={false} canSuggest={true} currentUser={currentUser} profileUser={entity} trigger={setlistTrigger} setTrigger={setSetlistTrigger} />
                    </div>
                )}
            </>
        )}
        </>
        )}
      </div>

      {showReportModal && !isPage && (
        <ReportModal
          currentUser={currentUser}
          targetType="user"
          targetId={entity.id}
          targetAuthorId={entity.id}
          targetAuthorName={entity.username}
          onClose={() => setShowReportModal(false)}
          onUserBlocked={() => {
            setIsBlocked(true)
            setIsConnection(false)
          }}
        />
      )}
    </>
  )
}