import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { BrowserRouter, useSearchParams } from 'react-router-dom'
import { supabase } from './supabaseClient'
import Auth from './Auth'
import Onboarding from './Onboarding'
import SplashScreen from './SplashScreen' 
import Ticker from './Ticker'
import { GlobalToast } from './GlobalToast'
import GlobalHeader from './GlobalHeader'
import BottomNav from './BottomNav'
import BackgroundManager from './BackgroundManager'
import { awardLifestylePoints, getTodayBlackHillsKey, getBlackHillsDayStartUtcIso, redeemReceiptCode, recordVenueVisit, getBlockedUserIdsSet, getDistanceInFeet } from './utils'
import LegalAgreementGate, { hasUserAcceptedCurrentLegal } from './LegalAgreements'

// 🟢 NEW: Direct Code Splitting for the flattened navigation & overlays
const PublicProfile = lazy(() => import('./PublicProfile'))
const VibeCode = lazy(() => import('./VibeCode'))
const VenueVisitShowcaseModal = lazy(() => import('./VenueVisitShowcaseModal'))
const Home = lazy(() => import('./Home')) // <--- ADD THIS LINE
const MainFeed = lazy(() => import('./MainFeed'))
const EventsFeed = lazy(() => import('./EventsFeed')) // Serves as the Venues List
const Profile = lazy(() => import('./Profile'))
const Leaderboard = lazy(() => import('./Leaderboard'))
const Events = lazy(() => import('./Events'))
const AdminPanel = lazy(() => import('./AdminPanel'))
const Map = lazy(() => import('./Map'))
const Live = lazy(() => import('./Live'))
const Shop = lazy(() => import('./Shop'))
const Settings = lazy(() => import('./Settings'))
const SongBook = lazy(() => import('./Songbook'))
const Projector = lazy(() => import('./Projector'))
const JournalFeed = lazy(() => import('./JournalFeed')) // 🟢 Add this import!
const Group = lazy(() => import('./Group'))
const About = lazy(() => import('./About'))
const Community = lazy(() => import('./Community'));
const Sports = lazy(() => import('./Sports'));

// 🟢 NEW: Maps specific tabs to their parent "Hubs" for dynamic bottom navigation
const HUB_MAP = {
    'Profile': 'SOCIAL', 'Feed': 'SOCIAL', 'Journal': 'SOCIAL', 'Groups': 'SOCIAL',
    'Map': 'LOCAL', 'Venues': 'LOCAL', 'Events': 'LOCAL', 'Community': 'LOCAL',
    'Songbook': 'LIVE', 'Sports': 'LIVE', 'KSocial': 'LIVE', 'Leagues': 'LIVE',
    'Dashboard': 'OPTIONS', 'Shop': 'OPTIONS', 'About': 'OPTIONS', 'Settings': 'OPTIONS', 'FAQ': 'OPTIONS', 'Contact': 'OPTIONS', 'Admin Dashboard': 'OPTIONS'
}

const getInitialSplash = () => {
    const hour = new Date().getHours()
    let currentPhase = 'Midnight'
    
    if (hour >= 6 && hour < 10) currentPhase = 'Morning'
    else if (hour >= 10 && hour < 12) currentPhase = 'Day'
    else if (hour >= 12 && hour < 14) currentPhase = 'Noon'
    else if (hour >= 14 && hour < 17) currentPhase = 'Afternoon'
    else if (hour >= 17 && hour < 20) currentPhase = 'Evening'
    else if (hour >= 20 && hour < 24) currentPhase = 'Night'

    const todayStr = new Date().toDateString()
    const cacheKey = `bhnl_splash_${todayStr}`
    const lastPhase = localStorage.getItem(cacheKey)

    if (lastPhase === currentPhase) return false 
    return currentPhase
}

function MainApp() {
  const [searchParams, setSearchParams] = useSearchParams()
  const hasSharePayload = Boolean(
      searchParams.get('share_title') ||
      searchParams.get('share_text') ||
      searchParams.get('share_url')
  )
  // Default tab is 'Home', 'KSocial' when scanning a KSocial Join QR, or 'Feed' if launched via Web Share Target
  const activeTab = searchParams.get('tab') || (searchParams.get('join') ? "KSocial" : hasSharePayload ? "Feed" : "Home")
  const activeHub = HUB_MAP[activeTab] || 'SOCIAL'; // Pure derived state

  const [session, setSession] = useState(null)
  const [currentUser, setCurrentUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [viewingEntity, setViewingEntity] = useState(null)
  const [showSplash, setShowSplash] = useState(getInitialSplash)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState(null)
  const [showVibeCode, setShowVibeCode] = useState(false)
  const [venueVisitShowcase, setVenueVisitShowcase] = useState(null) // { venueName, visitResult }
  const [rewardToast, setRewardToast] = useState(null) 
  const [notificationToast, setNotificationToast] = useState(null) 
  const [showNotifications, setShowNotifications] = useState(false) 
  const [forceFriendView, setForceFriendView] = useState(false)

  const [simulatedRole, setSimulatedRole] = useState(null)
  const [testOnboardingType, setTestOnboardingType] = useState(null)
  const pageTouchStartRef = useRef(null)

  // Capture incoming "Share to BHNL" and Receipt QR payloads immediately so they persist across auth/lazy loads
  useEffect(() => {
      const sTitle = searchParams.get('share_title')
      const sText = searchParams.get('share_text')
      const sUrl = searchParams.get('share_url')
      if (sTitle || sText || sUrl) {
          sessionStorage.setItem('bhnl_pending_share', JSON.stringify({
              title: sTitle || '',
              text: sText || '',
              url: sUrl || ''
          }))
      }
      const receiptCode = searchParams.get('receipt') || searchParams.get('receipt_code')
      if (receiptCode) {
          sessionStorage.setItem('bhnl_pending_receipt', receiptCode.trim().toUpperCase())
      }
      const visitVenue = searchParams.get('visit') || searchParams.get('checkin')
      if (visitVenue) {
          sessionStorage.setItem('bhnl_pending_visit', JSON.stringify({
              venueName: visitVenue.trim(),
              source: (searchParams.get('source') || 'flyer').trim().toLowerCase()
          }))
      }
  }, [searchParams])

  // Apply Dark Mode (default) or Light Mode on mount
  useEffect(() => {
      const savedTheme = localStorage.getItem('bhnl_theme_mode') || 'dark'
      document.documentElement.setAttribute('data-theme', savedTheme)
  }, [])

  // Hydrate systemConfig instantly from sessionStorage while fetching fresh config in background
  const [systemConfig, setSystemConfig] = useState(() => {
      try {
          const cached = sessionStorage.getItem('bhnl_sys_config_v1')
          return cached ? JSON.parse(cached) : {}
      } catch {
          return {}
      }
  })

  useEffect(() => {
      async function fetchConfig() {
          const { data } = await supabase.from('system_config').select('page_visibility').maybeSingle()
          if (data && data.page_visibility) {
              setSystemConfig(data.page_visibility)
              try {
                  sessionStorage.setItem('bhnl_sys_config_v1', JSON.stringify(data.page_visibility))
              } catch {}
          }
      }
      fetchConfig()

      // 🟢 NEW: Realtime listener so the Nav Dock updates instantly when an Admin changes settings
      const configSub = supabase.channel('system-config-changes')
          .on('postgres', { event: 'UPDATE', schema: 'public', table: 'system_config' }, (payload) => {
              if (payload.new && payload.new.page_visibility) {
                  setSystemConfig(payload.new.page_visibility)
                  try {
                      sessionStorage.setItem('bhnl_sys_config_v1', JSON.stringify(payload.new.page_visibility))
                  } catch {}
              }
          }).subscribe()

      return () => supabase.removeChannel(configSub)
  }, [])

  const joinSessionId = searchParams.get('join')
  const isGuestMode = searchParams.get('guest') === 'true'

  useEffect(() => {
      if (showSplash && typeof showSplash === 'string') {
          const todayStr = new Date().toDateString()
          localStorage.setItem(`bhnl_splash_${todayStr}`, showSplash)
      }
  }, [showSplash])

  const showReward = (title, points) => {
      if (points !== undefined && points !== null && points !== 0 && points !== '0') {
          const formatted = typeof points === 'number' ? `${points} L$` : String(points)
          setRewardToast({ title, points: formatted })
          setTimeout(() => setRewardToast(null), 5000)
      }
  }

  useEffect(() => {
      const handleRewardEvent = (e) => {
          if (e?.detail) {
              showReward(e.detail.title, e.detail.points)
          }
      }
      const handleBlockedChange = (e) => {
          if (e?.detail?.updatedDetails) {
              setCurrentUser(prev => prev ? { ...prev, details: e.detail.updatedDetails } : prev)
          }
      }
      window.addEventListener('bhnl-reward-earned', handleRewardEvent)
      window.addEventListener('bhnl-blocked-users-changed', handleBlockedChange)
      return () => {
          window.removeEventListener('bhnl-reward-earned', handleRewardEvent)
          window.removeEventListener('bhnl-blocked-users-changed', handleBlockedChange)
      }
  }, [])

  const sessionUserId = session?.user?.id || null;

  const fetchUser = async (uid = sessionUserId) => {
    if (!uid) return;
    const nowIso = new Date().toISOString();
    const profileCacheKey = `bhnl_profile_cache_${uid}`;

    // Instant stale-while-revalidate hydration so returning users bypass the spinner on reload
    try {
      const cachedRaw = sessionStorage.getItem(profileCacheKey);
      if (cachedRaw) {
        const cachedProf = JSON.parse(cachedRaw);
        if (cachedProf?.id === uid) {
          setCurrentUser(prev => prev || cachedProf);
          setLoading(false);
        }
      }
    } catch {}

    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (data) {
      if (data.details?.theme_mode && !localStorage.getItem('bhnl_theme_mode')) {
        localStorage.setItem('bhnl_theme_mode', data.details.theme_mode);
        document.documentElement.setAttribute('data-theme', data.details.theme_mode);
        window.dispatchEvent(new CustomEvent('bhnl-theme-change', { detail: data.details.theme_mode }));
      }
      const hydratedUser = { ...data, last_active: nowIso };
      setCurrentUser(hydratedUser);
      setLoading(false);

      try {
        sessionStorage.setItem(profileCacheKey, JSON.stringify(hydratedUser));
      } catch {}

      if (joinSessionId && !isGuestMode) {
        localStorage.setItem('bhnl_joined_session', joinSessionId)
        setSearchParams({ tab: 'KSocial' }, { replace: true })
      }

      // Run non-blocking background startup tasks AFTER the UI is already interactive
      supabase.from('profiles').update({ last_active: nowIso }).eq('id', uid).then(() => {});

      if ((data.onboarding_complete || data.onboarding_completed) && data.account_type !== 'Temp/Guest') {
        const todayKey = getTodayBlackHillsKey()

        // 1. Daily login bonus (+50 L$, strictly once per Black Hills calendar day)
        awardLifestylePoints(supabase, uid, 50, {
          title: 'Daily Login Bonus!',
          guardKey: `daily_login_${todayKey}`
        }).then(rewardRes => {
          if (rewardRes?.updatedDetails) {
            setCurrentUser(prev => {
              if (!prev) return prev
              const next = {
                ...prev,
                lifestyle_points: rewardRes.newTotal ?? prev.lifestyle_points,
                details: rewardRes.updatedDetails
              }
              try { sessionStorage.setItem(profileCacheKey, JSON.stringify(next)) } catch {}
              return next
            })
          }
        }).catch(() => {})

        // 2. Daily GeoGifts respawn notification check (background)
        const geoGiftLocalKey = `bhnl_geogift_notified_${uid}_${todayKey}`
        if (!localStorage.getItem(geoGiftLocalKey)) {
          localStorage.setItem(geoGiftLocalKey, 'checking')
          const dayStartIso = getBlackHillsDayStartUtcIso()
          Promise.all([
            supabase
              .from('notifications')
              .select('id')
              .eq('user_id', uid)
              .eq('title', '🎁 Daily GeoGifts Respawned!')
              .gte('created_at', dayStartIso)
              .limit(1),
            supabase
              .from('geo_gifts')
              .select('*', { count: 'exact', head: true })
              .gte('expires_at', new Date().toISOString())
          ]).then(async ([{ data: existingGeoNotif }, { count: activeGeoCount }]) => {
            if (!existingGeoNotif || existingGeoNotif.length === 0) {
              if ((activeGeoCount || 0) > 0) {
                await supabase.from('notifications').insert([{
                  user_id: uid,
                  title: '🎁 Daily GeoGifts Respawned!',
                  content: `${activeGeoCount} fresh GeoGifts have successfully respawned near Black Hills venues for today! Tap to open the Map and claim them.`
                }])
                localStorage.setItem(geoGiftLocalKey, '1')
              } else {
                localStorage.removeItem(geoGiftLocalKey)
              }
            } else {
              localStorage.setItem(geoGiftLocalKey, '1')
            }
          }).catch(() => {
            localStorage.removeItem(geoGiftLocalKey)
          })
        }
      }
    } else {
      setLoading(false);
    }
  };

  // Prefetch the most frequently visited route chunks during browser idle time for instant tab transitions
  useEffect(() => {
    if (!sessionUserId) return
    const prefetchCoreTabs = () => {
      import('./Home').catch(() => {})
      import('./MainFeed').catch(() => {})
      import('./Profile').catch(() => {})
      import('./EventsFeed').catch(() => {})
    }
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = window.requestIdleCallback(prefetchCoreTabs, { timeout: 2500 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = setTimeout(prefetchCoreTabs, 1200)
    return () => clearTimeout(timer)
  }, [sessionUserId])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
        setSession(session)
        if (!session) setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        setSession(session)
        if (!session) setLoading(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (sessionUserId) fetchUser(sessionUserId);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && sessionUserId) {
        const nowIso = new Date().toISOString();
        supabase.from('profiles').update({ last_active: nowIso }).eq('id', sessionUserId).then(() => {});
        supabase.from('profiles').select('*').eq('id', sessionUserId).maybeSingle()
          .then(({ data }) => { if (data) setCurrentUser({ ...data, last_active: nowIso }); });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [sessionUserId])

  useEffect(() => {
    const view = searchParams.get('view')
    if (!view) {
        setViewingEntity(null)
        setForceFriendView(false)
    }
    if (activeTab !== 'Search') {
        setSearchResults(null)
        setSearchQuery('')
    }
  }, [searchParams, activeTab])

  useEffect(() => {
    if (!currentUser) return
    const notifSubscription = supabase.channel('realtime-notifs')
      .on('postgres', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUser.id}` }, (payload) => {
          const newNotif = payload.new
          const pushEnabled = localStorage.getItem('bhnl_notifications_enabled') === 'true'

          if (pushEnabled && 'Notification' in window && Notification.permission === 'granted') {
              new Notification('BHNL Alert', { body: newNotif.content, icon: '/vite.svg', vibrate: [200, 100, 200] })
          } else {
              setNotificationToast(`🔔 Alert: ${newNotif.content}`)
              setTimeout(() => setNotificationToast(null), 5000)
          }
      }).subscribe()

    return () => supabase.removeChannel(notifSubscription)
  }, [currentUser])

  const processedReceiptRef = useRef(null)
  const processedVisitRef = useRef(null)

  useEffect(() => {
    const handleIncomingVenueVisitUrl = async () => {
      if (!currentUser?.id) return
      let targetVenue = searchParams.get('visit') || searchParams.get('checkin')
      let visitSource = (searchParams.get('source') || 'flyer').trim().toLowerCase()

      if (!targetVenue) {
        const pendingRaw = sessionStorage.getItem('bhnl_pending_visit')
        if (pendingRaw) {
          try {
            const parsed = JSON.parse(pendingRaw)
            targetVenue = parsed.venueName
            visitSource = parsed.source || 'flyer'
          } catch {}
        }
      }

      if (!targetVenue) return
      const cleanVenue = targetVenue.trim()
      const dedupeKey = `${cleanVenue.toLowerCase()}_${Math.floor(Date.now() / 10000)}`
      if (!cleanVenue || processedVisitRef.current === dedupeKey) return
      processedVisitRef.current = dedupeKey
      sessionStorage.removeItem('bhnl_pending_visit')

      if (searchParams.get('visit') || searchParams.get('checkin')) {
        setSearchParams({ tab: activeTab }, { replace: true })
      }

      const visitRes = await recordVenueVisit(supabase, currentUser, cleanVenue, { source: visitSource })
      if (visitRes.ok && visitRes.bonusApplied && typeof visitRes.newTotalLp === 'number') {
        setCurrentUser(prev => prev ? { ...prev, lifestyle_points: visitRes.newTotalLp } : prev)
      }
      setVenueVisitShowcase({ venueName: cleanVenue, visitResult: visitRes })
    }
    handleIncomingVenueVisitUrl()
  }, [currentUser?.id, searchParams])

  useEffect(() => {
    const handleIncomingReceiptUrl = async () => {
      if (!currentUser?.id) return
      const receiptParam =
        searchParams.get('receipt') ||
        searchParams.get('receipt_code') ||
        sessionStorage.getItem('bhnl_pending_receipt')
      if (!receiptParam) return
      const normalized = receiptParam.trim().toUpperCase()
      if (!normalized || processedReceiptRef.current === normalized) return
      processedReceiptRef.current = normalized
      sessionStorage.removeItem('bhnl_pending_receipt')

      // Remove receipt param from URL cleanly so refreshing won't re-trigger
      if (searchParams.get('receipt') || searchParams.get('receipt_code')) {
        setSearchParams({ tab: activeTab === 'Home' ? 'Profile' : activeTab }, { replace: true })
      }

      const res = await redeemReceiptCode(supabase, currentUser, normalized)
      if (res.ok) {
        if (typeof res.newTotalLp === 'number') {
          setCurrentUser(prev => prev ? { ...prev, lifestyle_points: res.newTotalLp } : prev)
        }
        setNotificationToast(`🧾 Receipt applied from ${res.venueName}! +${res.totalEarned} L$ deposited.`)
        setTimeout(() => setNotificationToast(null), 6500)
      } else {
        setNotificationToast(`⚠️ ${res.message || 'Receipt could not be redeemed.'}`)
        setTimeout(() => setNotificationToast(null), 6000)
      }
    }
    handleIncomingReceiptUrl()
  }, [currentUser?.id, searchParams])

  useEffect(() => {
    const handleVibeScan = async () => {
      if (!currentUser) return
      const targetId = searchParams.get('connect')

      if (targetId && targetId !== currentUser.id) {
        const { data: existing } = await supabase.from('connections').select('id').eq('follower_id', currentUser.id).eq('target_id', targetId).maybeSingle()

        if (!existing) {
            await supabase.from('connections').insert([
                { follower_id: currentUser.id, target_id: targetId, connection_type: 'friend' },
                { follower_id: targetId, target_id: currentUser.id, connection_type: 'friend' }
            ])
            await awardLifestylePoints(supabase, currentUser.id, 40, {
                title: 'New Friend Connection!',
                guardKey: `friend_${targetId}`
            })
        }
        setSearchParams({ tab: activeTab, view: 'profile' }, { replace: true })
        setViewingEntity({ id: targetId }) 
      }
    }
    handleVibeScan()
  }, [currentUser, searchParams])

  useEffect(() => {
    if (!currentUser?.id) return;
    let watchId = null;
    let bestFix = null; // { lat, lng, accuracy, timestamp }
    let lastSavedFix = null; // { lat, lng, accuracy, timestamp }

    const handleGpsFix = async (position, { forceSave = false } = {}) => {
      const { latitude, longitude, accuracy } = position.coords || {};
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

      const acc = Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 9999;
      const now = Date.now();

      // Reject extreme IP/cell-tower spikes (>1500m) outright so we never teleport users miles away
      if (acc > 1500) return;

      // Reject noisy coarse readings (>150m) once we have a recent tighter GPS lock
      const bestIsFresh = bestFix && (now - bestFix.timestamp < 3 * 60 * 1000);
      if (bestIsFresh && acc > 150 && acc > bestFix.accuracy * 2.2) {
        return;
      }
      if (bestIsFresh && bestFix.accuracy <= 65 && acc > 150) {
        return;
      }

      // Track the tightest recent fix (or refresh bestFix when moving cleanly with solid accuracy)
      if (
        !bestFix ||
        acc <= bestFix.accuracy ||
        (acc <= 65 && now - bestFix.timestamp >= 15000) ||
        (now - bestFix.timestamp > 2 * 60 * 1000 && acc <= 150)
      ) {
        bestFix = { lat: latitude, lng: longitude, accuracy: acc, timestamp: now };
      }

      // Broadcast instant local fix to Map.jsx so the self pin & accuracy ring snap immediately
      const fixDetail = { lat: latitude, lng: longitude, accuracy: acc, timestamp: now };
      try {
        sessionStorage.setItem('bhnl_last_gps_fix', JSON.stringify(fixDetail));
      } catch {}
      window.dispatchEvent(new CustomEvent('bhnl-gps-update', { detail: fixDetail }));

      const isFirstSave = !lastSavedFix;
      const isAccuracyUpgrade =
        lastSavedFix &&
        acc < lastSavedFix.accuracy * 0.75 &&
        (lastSavedFix.accuracy - acc) >= 10;
      const movedFeet = lastSavedFix
        ? getDistanceInFeet(lastSavedFix.lat, lastSavedFix.lng, latitude, longitude)
        : Infinity;
      const elapsedMs = lastSavedFix ? now - lastSavedFix.timestamp : Infinity;
      const isMeaningfulMove = movedFeet >= 25 && elapsedMs >= 15000 && acc <= 150;
      const isHeartbeat = elapsedMs >= 60000 && acc <= Math.max(150, (bestFix?.accuracy || 150) * 1.5);

      if (forceSave || isFirstSave || isAccuracyUpgrade || isMeaningfulMove || isHeartbeat) {
        lastSavedFix = { lat: latitude, lng: longitude, accuracy: acc, timestamp: now };
        const nowIso = new Date().toISOString();
        await supabase.from('profiles').update({
          current_lat: latitude,
          current_lng: longitude,
          last_active: nowIso
        }).eq('id', currentUser.id);
      }
    };

    const pingLocation = () => {
      const isEnabled = localStorage.getItem('bhnl_location_enabled') === 'true';
      if (isEnabled && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => handleGpsFix(pos),
          () => {},
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );

        watchId = navigator.geolocation.watchPosition(
          (position) => handleGpsFix(position),
          (err) => console.warn('Radar Sweep Warning:', err?.message || err),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );
      }
    };
    pingLocation();

    const handleVisibilityLocationSync = () => {
      if (document.visibilityState === 'visible' && localStorage.getItem('bhnl_location_enabled') === 'true' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => handleGpsFix(pos),
          () => {},
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityLocationSync);

    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      document.removeEventListener('visibilitychange', handleVisibilityLocationSync);
    };
  }, [currentUser?.id]);

  useEffect(() => {
      if (currentUser?.account_type === 'Temp_Crawl' && activeTab !== 'KSocial') {
          supabase.auth.signOut().then(() => { window.location.href = '/?mode=login' })
      }
  }, [activeTab, currentUser])

  // 🟢 NEW: Global State Sync (Instantly updates L$ everywhere)
  useEffect(() => {
    if (!session?.user?.id) return;
    
    const profileSub = supabase.channel('global-profile-sync')
      .on('postgres', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${session.user.id}` }, (payload) => {
          setCurrentUser(payload.new);
      }).subscribe();
      
    return () => supabase.removeChannel(profileSub);
  }, [session?.user?.id]);

  // 🟢 UPDATED: Change Tab function now dynamically switches the active Hub
  const changeTab = (newTab) => {
      setSearchParams({ tab: newTab });
  }

  const executeSearch = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (searchQuery.trim()) {
      const query = `%${searchQuery}%`
      
      // 🟢 UPDATED: Uses .or() to search Venue Names AND Page Types
      const { data: pages } = await supabase.from('pages')
          .select('*')
          .or(`name.ilike.${query},page_type.ilike.${query}`)
          
      const { data: profiles } = await supabase.from('profiles')
          .select('*')
          .ilike('username', query)

      const blockedSet = getBlockedUserIdsSet(currentUser)
      const visibleProfiles = (profiles || []).filter(p => !blockedSet.has(String(p.id)))

      setSearchResults({ pages: pages || [], profiles: visibleProfiles })
      setSearchParams({ tab: 'Search' })
    }
  }

  const onViewEntity = async (name) => {
    if (!name) return
    const { data: page } = await supabase.from('pages').select('*').ilike('name', name).limit(1).maybeSingle()
    if (page) {
        setViewingEntity(page)
        setSearchParams({ tab: activeTab, view: 'profile' })
        return
    }
    const { data: profile } = await supabase.from('profiles').select('*').ilike('username', name).limit(1).maybeSingle()
    if (profile) {
        setViewingEntity(profile)
        setSearchParams({ tab: activeTab, view: 'profile' })
        return
    }
    alert("This entity hasn't been added to the directory yet!")
  }

  // 🟢 Immediate Projector Intercept (after all hooks so Rules of Hooks are always respected)
  if (activeTab === 'Projector') {
      return (
          <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center text-white font-['Bebas_Neue'] text-4xl animate-pulse">Loading Display...</div>}>
              <Projector />
          </Suspense>
      )
  }

  if (joinSessionId && isGuestMode) {
      return (
          <div className="min-h-screen bg-[#090812] font-sans selection:bg-yellow-500/30">
              <BackgroundManager />
              <GlobalToast />
              <div className="pt-8">
                  <Suspense fallback={<div className="text-white text-center mt-20">Loading...</div>}>
                      <Live currentUser={null} forceJoinId={joinSessionId} forceGuest={true} />
                  </Suspense>
              </div>
          </div>
      )
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-[#030712]"><div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div></div>

  if (!session) return <Auth />
  if (session && !currentUser) return <div className="flex justify-center mt-32"><div className="w-16 h-16 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div></div>
  
  if (currentUser?.account_status === 'pending' && currentUser?.account_type !== 'Admin') {
      return (
          <div className="min-h-screen bg-[#030712] flex items-center justify-center p-4">
              <div className="bg-[#090812] border border-yellow-500/30 p-8 rounded-3xl text-center max-w-md shadow-[0_0_30px_rgba(234,179,8,0.15)]">
                  <span className="text-6xl mb-4 block animate-pulse">⏳</span>
                  <h2 className="text-3xl font-['Bebas_Neue'] text-white tracking-widest mb-2">Application Pending</h2>
                  <p className="text-gray-400 text-sm mb-6">Your request to become a <strong className="text-blue-400">{currentUser.account_type}</strong> is currently under review by our moderation team.</p>
                  <button onClick={() => supabase.auth.signOut()} className="mt-4 text-xs text-gray-500 font-bold uppercase tracking-widest hover:text-white transition-colors">Sign Out</button>
              </div>
          </div>
      )
  }

  const isCompleted = currentUser?.onboarding_completed || currentUser?.onboarding_complete;
  if ((!isCompleted && currentUser?.account_type !== 'Admin') || testOnboardingType) {
      const isApprovedRole = currentUser?.account_status === 'approved' && ['Host', 'Venue', 'Performer'].includes(currentUser?.account_type)
      return <Onboarding 
          session={session} 
          forcedType={testOnboardingType || (isApprovedRole ? currentUser.account_type : null)}
          onComplete={() => {
              if (testOnboardingType) setTestOnboardingType(null) 
              else {
                  setCurrentUser({ ...currentUser, onboarding_completed: true, onboarding_complete: true })
                  window.location.reload()
              }
          }} 
      />
  }

  // 🟢 MANDATORY LEGAL AGREEMENTS GATE:
  // Any authenticated user who has not yet completed the current User Agreements & Privacy Policy checklist
  // must complete it before entering the app.
  const isTempGuest = currentUser?.account_type === 'Temp/Guest' || currentUser?.account_type === 'Temp_Crawl';
  if (currentUser && !isTempGuest && !hasUserAcceptedCurrentLegal(currentUser)) {
      return (
          <LegalAgreementGate
              currentUser={currentUser}
              onAccepted={(updatedUser) => setCurrentUser(updatedUser)}
          />
      )
  }

  const effectiveUser = simulatedRole ? { ...currentUser, account_type: simulatedRole } : currentUser;

  // 🟢 NEW: Extract user colors and generate hex-alpha combinations for the glow
  const userPrimary = effectiveUser?.primary_color || '#4f8cff';
  const userSecondary = effectiveUser?.secondary_color || '#22d4c8';
  const userAccent = effectiveUser?.accent_color || '#f5557a';

  const themeStyle = {
    '--user-primary': userPrimary,
    '--user-primary-glow': `${userPrimary}40`, // 40 adds 25% opacity for outer glows
    '--user-secondary': userSecondary,
    '--user-secondary-glow': `${userSecondary}40`,
    '--user-accent': userAccent,
    '--user-accent-glow': `${userAccent}40`,
  };

  const ALL_TABS = ['Profile', 'Feed', 'Venues', 'Songbook', 'KSocial', 'Map', 'Leagues', 'Shop', 'Settings']

  // 🟢 UPDATED: Unlocks all tabs to be displayed on the Nav Bar simultaneously
  // Shop is hidden for non-Admin users while the Vault Economy is under construction
  const getAvailableTabs = () => {
      let tabs = ['Home', 'Profile', 'Feed', 'Journal', 'Groups', 'Map', 'Venues', 'Events', 'Community', 'Songbook', 'Sports', 'KSocial', 'Leagues']

      if (effectiveUser?.account_type === 'Admin') {
          tabs.unshift('Admin Dashboard')
          tabs.push('Shop')
      }

      if (effectiveUser?.account_type !== 'Admin') {
          tabs = tabs.filter(tab => systemConfig[`show${tab}`] !== false)
      }

      if (!tabs.includes('Settings')) {
          tabs.push('Settings')
      }

      return [...new Set(tabs)]
  }

  const tabs = getAvailableTabs()

  const hasHorizontalScrollAncestor = (el) => {
      let cur = el
      while (cur && cur !== document.body) {
          if (cur.dataset && cur.dataset.noPageSwipe === 'true') return true
          const tag = (cur.tagName || '').toLowerCase()
          if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
          const style = window.getComputedStyle(cur)
          if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 8) {
              return true
          }
          cur = cur.parentElement
      }
      return false
  }

  const handlePageTouchStart = (e) => {
      if (viewingEntity || !e.touches || e.touches.length !== 1) {
          pageTouchStartRef.current = null
          return
      }
      if (hasHorizontalScrollAncestor(e.target)) {
          pageTouchStartRef.current = null
          return
      }
      pageTouchStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY
      }
  }

  const handlePageTouchEnd = (e) => {
      if (!pageTouchStartRef.current || viewingEntity || !e.changedTouches || e.changedTouches.length === 0) return
      const dx = e.changedTouches[0].clientX - pageTouchStartRef.current.x
      const dy = e.changedTouches[0].clientY - pageTouchStartRef.current.y
      pageTouchStartRef.current = null

      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          const currentIdx = tabs.indexOf(activeTab)
          if (currentIdx === -1) return
          if (dx < 0 && currentIdx < tabs.length - 1) {
              // Swipe Left -> Next tab in BottomNav order
              changeTab(tabs[currentIdx + 1])
              window.scrollTo({ top: 0, behavior: 'smooth' })
          } else if (dx > 0 && currentIdx > 0) {
              // Swipe Right -> Previous tab in BottomNav order
              changeTab(tabs[currentIdx - 1])
              window.scrollTo({ top: 0, behavior: 'smooth' })
          }
      }
  }

  // 🟢 NEW: Handles Notification Click Routing Safely
  const handleNotifRoute = (notif) => {
      if (!notif) return;
      
      // Extract fields to determine intent safely (handles older notifications without a 'type')
      const typeStr = (notif.type || '').toLowerCase();
      const titleStr = (notif.title || '').toLowerCase();
      const contentStr = (notif.content || '').toLowerCase();
      
      const isGeoGift =
          typeStr.includes('geogift') ||
          titleStr.includes('geogift') ||
          contentStr.includes('geogift') ||
          titleStr.includes('cache claimed');
      const isCommunity =
          typeStr.includes('community') ||
          titleStr.includes('community board') ||
          contentStr.includes('[post:');
      const isSocial = typeStr.includes('post') || titleStr.includes('post') || titleStr.includes('comment') || titleStr.includes('like') || contentStr.includes('replied');
      const isEvent = typeStr.includes('event') || titleStr.includes('event');
      const isLpReward = titleStr.includes('l$') || contentStr.includes('l$');

      // 0a. Admin Content Reports -> Navigate straight to Admin Dashboard
      if (titleStr.includes('content report') && effectiveUser?.account_type === 'Admin') {
          setSearchParams({ tab: 'Admin Dashboard' });
      }
      // 0b. GeoGifts Respawned / Claimed -> Navigate straight to the Live Map
      else if (isGeoGift) {
          setSearchParams({ tab: 'Map' });
      }
      // 0b. Community Board Updates -> Navigate directly to the Community Board post
      else if (isCommunity) {
          const match = (notif.content || '').match(/\[post:([^\]]+)\]/i);
          const postId = notif.target_id || (match ? match[1] : '');
          if (postId) {
              setSearchParams({ tab: 'Community', post: postId });
          } else {
              setSearchParams({ tab: 'Community' });
          }
      }
      // 1. Social Engagements -> Navigate to Feed
      else if (isSocial) {
          setSearchParams({ tab: 'Feed', view: 'post', id: notif.target_id || '' });
      } 
      // 2. Events -> Navigate to Venues List
      else if (isEvent) {
          setSearchParams({ tab: 'Venues', view: 'venue', id: notif.target_id || '' });
      } 
      // 3. Entity Views (Friend requests, follows, specific venues)
      else if (typeStr.includes('venue') || typeStr.includes('friend') || titleStr.includes('friend')) {
          // Only fire onViewEntity if we actually have a target_id that represents a username/venue name
          if (notif.target_id) {
              onViewEntity(notif.target_id);
          } else {
              setSearchParams({ tab: 'Profile' }); 
          }
      }
      // 4. L$ Points / Wallet Rewards -> Navigate to Profile
      else if (isLpReward) {
          setSearchParams({ tab: 'Profile' });
      }
      // 5. Default Fallback
      else {
          setSearchParams({ tab: 'Home' });
      }
  }

  return (
    <div className="min-h-screen bg-transparent text-gray-200 font-['DM_Sans'] pb-20 relative overflow-hidden" style={themeStyle}>
      {simulatedRole && (
          <button 
              onClick={() => setSimulatedRole(null)}
              className="fixed bottom-24 right-4 z-[999] bg-red-600 text-white px-4 py-3 rounded-full font-bold uppercase tracking-widest text-xs shadow-[0_0_20px_rgba(220,38,38,0.5)] animate-bounce"
          >
              Exit {simulatedRole} View
          </button>
      )}
      
      <BackgroundManager />
      <GlobalToast /> 

      {rewardToast && (
        <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-[600] animate-fade-in">
            <div className="bg-gradient-to-r from-yellow-600 via-orange-500 to-yellow-600 p-[2px] rounded-full shadow-[0_0_30px_rgba(234,179,8,0.4)]">
                <div className="bg-black/95 backdrop-blur-xl px-6 py-3 rounded-full flex items-center gap-4">
                    <div className="text-3xl animate-bounce">🎁</div>
                    <div>
                        <p className="text-white font-bold text-[10px] uppercase tracking-widest shadow-black">{rewardToast.title}</p>
                        <p className="text-yellow-400 font-['Bebas_Neue'] text-3xl leading-none tracking-wider drop-shadow-[0_0_10px_rgba(250,204,21,0.8)]">+{rewardToast.points}</p>
                    </div>
                </div>
            </div>
        </div>
      )}
      {notificationToast && (
        <div className="fixed top-4 left-1/2 transform -translate-x-1/2 z-[600] animate-fade-in">
            <div className="bg-blue-600 border border-blue-400 px-6 py-3 rounded-full shadow-[0_0_20px_rgba(59,130,246,0.6)]">
                <p className="text-white text-sm font-bold">{notificationToast}</p>
            </div>
        </div>
      )}

      <GlobalHeader 
          currentUser={effectiveUser}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          executeSearch={executeSearch}
          showNotifications={showNotifications}
          setShowNotifications={setShowNotifications}
          setShowVibeCode={setShowVibeCode}
          onViewEntity={onViewEntity}
          onNotifRoute={handleNotifRoute} // 🟢 NEW: Pass routing function
          onHomeClick={() => setSearchParams({ tab: 'Home' })}
      />

      <Ticker />

      <main
          onTouchStart={handlePageTouchStart}
          onTouchEnd={handlePageTouchEnd}
          className="max-w-2xl mx-auto relative z-10 w-full transition-all duration-300 pb-28"
      >
        <Suspense fallback={<div className="flex justify-center mt-20"><div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div></div>}>
          {viewingEntity ? (
            <PublicProfile 
                entity={viewingEntity} 
                onClose={() => { setSearchParams({ tab: activeTab }) }} 
                currentUser={effectiveUser} 
                onViewEntity={onViewEntity}
                forceAccess={forceFriendView ? 'friend' : null} 
            />
          ) : (
            <div key={activeTab} className="animate-fade-in w-full h-full mt-4">
              {activeTab === 'Search' && searchResults && (
                <div className="p-4 animate-fade-in">
                  <h2 className="text-3xl font-['Bebas_Neue'] text-blue-400 mb-6">Search Results</h2>
                  {searchResults.pages.length === 0 && searchResults.profiles.length === 0 && <p className="text-gray-500 italic no-text-outline">No matches found.</p>}
                  <div className="space-y-4 no-text-outline">
                    {searchResults.pages.map(page => (
                      <div key={`page-${page.id}`} onClick={() => onViewEntity(page.name)} className="bg-gray-900 p-4 rounded-xl border border-gray-800 cursor-pointer hover:border-blue-500 transition-colors flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <img src={page.profile_pic || `https://api.dicebear.com/7.x/shapes/svg?seed=${page.name}`} loading="lazy" decoding="async" className="w-12 h-12 rounded-full border border-gray-700 object-cover bg-black" alt={page.name} referrerPolicy="no-referrer" onError={(e) => { e.target.onerror = null; e.target.src = `https://api.dicebear.com/7.x/shapes/svg?seed=${page.name}` }} />
                          <div className="min-w-0">
                            <h4 className="font-bold text-white text-lg truncate">{page.name}</h4>
                            {page.address && <p className="text-xs text-gray-400 truncate">{page.address}</p>}
                          </div>
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-blue-900/30 text-blue-400 border border-blue-500/30 flex-shrink-0">{page.page_type || 'Venue'}</span>
                      </div>
                    ))}
                    {searchResults.profiles.map(user => (
                      <div key={user.id} onClick={() => onViewEntity(user.username)} className="bg-gray-900 p-4 rounded-xl border border-gray-800 cursor-pointer hover:border-blue-500 transition-colors flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <img src={user.profile_pic || `https://api.dicebear.com/7.x/bottts/svg?seed=${user.username}`} loading="lazy" decoding="async" className="w-12 h-12 rounded-full border border-gray-700 object-cover bg-black" alt={user.username} referrerPolicy="no-referrer" onError={(e) => { e.target.onerror = null; e.target.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${user.username}` }} />
                          <h4 className="font-bold text-white text-lg truncate">{user.username}</h4>
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-cyan-900/30 text-cyan-400 border border-cyan-500/30 flex-shrink-0">{user.account_type || 'User'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* 🟢 NEW: Rendered Flat Tabs */}
              {/* 🟢 FIXED: Changed to 'Admin Dashboard' */}
              {activeTab === 'Home' && <Home changeTab={changeTab} currentUser={effectiveUser} />}
              {activeTab === 'Admin Dashboard' && <AdminPanel session={session} setSimulatedRole={setSimulatedRole} setShowSplash={setShowSplash} setTestOnboardingType={setTestOnboardingType} />}
              {activeTab === 'Feed' && <MainFeed currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              {activeTab === 'Venues' && <EventsFeed currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              {activeTab === 'Profile' && <Profile session={session} />}
              {activeTab === 'Events' && <Events currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              {activeTab === 'Leagues' && <Leaderboard currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              {activeTab === 'Songbook' && <SongBook currentUser={effectiveUser} />}
              {activeTab === 'Settings' && <Settings currentUser={effectiveUser} setCurrentUser={setCurrentUser} />}
              {activeTab === 'Map' && <Map currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              
              {/* 🟢 Handles the KSocial Tab */}
              {activeTab === 'KSocial' && <Live currentUser={effectiveUser} onViewEntity={onViewEntity} />}
              
              {activeTab === 'Shop' && <Shop currentUser={effectiveUser} />}
              
              {/* 🟢 NEW: Standalone Journal Route */}
              {activeTab === 'Journal' && <JournalFeed currentUser={effectiveUser} />}
              {activeTab === 'Groups' && <Group />}
              {activeTab === 'Community' && <Community currentUser={effectiveUser} />}
              {activeTab === 'Sports' && <Sports />}
              {(activeTab === 'FAQ' || activeTab === 'Contact') && <About />}
            </div>
          )}
        </Suspense>
      </main>

      <BottomNav 
          displayTabs={tabs}
          activeTab={activeTab}
          changeTab={changeTab}
          viewingEntity={viewingEntity}
      />

      {showVibeCode && (
        <Suspense fallback={null}>
          <VibeCode
            session={session}
            currentUser={effectiveUser}
            onClose={() => setShowVibeCode(false)}
            onViewEntity={onViewEntity}
            onOpenEntity={(entity) => {
              setViewingEntity(entity)
              setSearchParams({ tab: activeTab, view: 'profile' })
            }}
            onVenueVisitShowcase={(payload) => setVenueVisitShowcase(payload)}
            onNavigateTab={changeTab}
            onProfileUpdate={(patch) => {
              setCurrentUser(prev => prev ? { ...prev, ...patch } : prev)
            }}
          />
        </Suspense>
      )}

      {venueVisitShowcase && (
        <Suspense fallback={null}>
          <VenueVisitShowcaseModal
            venueName={venueVisitShowcase.venueName}
            visitResult={venueVisitShowcase.visitResult}
            onClose={() => setVenueVisitShowcase(null)}
            onOpenFullVenue={(vName) => onViewEntity(vName)}
          />
        </Suspense>
      )}
      {showSplash && <SplashScreen username={currentUser?.username} phase={showSplash} onComplete={() => setShowSplash(false)} />}
    </div>
  )
}

export default function App() {
  const isProjectorWindow =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('tab') === 'Projector'

  if (isProjectorWindow) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center text-white font-['Bebas_Neue'] text-4xl animate-pulse">Loading Display...</div>}>
        <Projector />
      </Suspense>
    )
  }

  return (
    <BrowserRouter>
      <MainApp />
    </BrowserRouter>
  )
}