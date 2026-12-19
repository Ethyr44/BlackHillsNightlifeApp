import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import {
  CURRENT_LEGAL_VERSION,
  LEGAL_DOCUMENTS,
  LegalDocumentsViewer,
  hasUserAcceptedCurrentLegal
} from './LegalAgreements'
import {
  getUserPrivacySettings,
  getBlockedUsersList,
  unblockUserOnProfile
} from './utils'

// Function helper to convert base64 VAPID key
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function Toggle({ id, checked, onChange, label, description }) {
  return (
    <div
      className="flex items-center justify-between gap-4 p-4 rounded-xl transition-all duration-150"
      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white/80" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{label}</p>
        <p className="text-[11px] text-white/30 mt-0.5 leading-relaxed" style={{ fontFamily: 'Inter, sans-serif' }}>{description}</p>
      </div>
      <button
        id={id}
        onClick={onChange}
        className="relative flex-shrink-0 w-11 h-6 rounded-full transition-all duration-200"
        style={{
          background: checked ? 'linear-gradient(135deg, #4f8cff, #2463d4)' : 'rgba(255,255,255,0.1)',
          boxShadow: checked ? '0 2px 8px rgba(79,140,255,0.35)' : 'none',
        }}
      >
        <span
          className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-all duration-200"
          style={{ transform: checked ? 'translateX(20px)' : 'translateX(0)', boxShadow: '0 1px 4px rgba(0,0,0,0.3)' }}
        />
      </button>
    </div>
  )
}

function Section({ title, accent, children }) {
  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div
        className="px-5 py-3.5 flex items-center gap-2"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}
      >
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: accent }} />
        <h3
          className="text-xs font-bold uppercase tracking-wider"
          style={{ fontFamily: 'Inter, sans-serif', color: accent }}
        >
          {title}
        </h3>
      </div>
      <div className="p-4 space-y-3">{children}</div>
    </div>
  )
}

export default function Settings({ currentUser, setCurrentUser }) {
  const [editName, setEditName] = useState(currentUser?.username || '')
  const [saveStatus, setSaveStatus] = useState(null) // null | 'saving' | 'success' | 'error'
  const [viewingLegalDocId, setViewingLegalDocId] = useState(null)
  const [locationEnabled, setLocationEnabled] = useState(() => localStorage.getItem('bhnl_location_enabled') === 'true')
  const [cameraEnabled, setCameraEnabled] = useState(() => {
    const saved = localStorage.getItem('bhnl_camera_enabled')
    if (saved !== null) return saved === 'true'
    return currentUser?.details?.camera_enabled === true
  })
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => localStorage.getItem('bhnl_notifications_enabled') === 'true')
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(() => {
    if (typeof currentUser?.email_notifications === 'boolean') return currentUser.email_notifications
    if (typeof currentUser?.details?.email_notifications === 'boolean') return currentUser.details.email_notifications
    const saved = localStorage.getItem('bhnl_email_notifications_enabled')
    return saved !== null ? saved === 'true' : true
  })
  const [themeMode, setThemeMode] = useState(() => {
    const saved = localStorage.getItem('bhnl_theme_mode')
    if (saved === 'light' || saved === 'dark') return saved
    if (currentUser?.details?.theme_mode === 'light' || currentUser?.details?.theme_mode === 'dark') {
      return currentUser.details.theme_mode
    }
    return 'dark'
  })

  const [privacySettings, setPrivacySettings] = useState(() => getUserPrivacySettings(currentUser))
  const [blockedUsers, setBlockedUsers] = useState(() => getBlockedUsersList(currentUser))

  useEffect(() => {
    setPrivacySettings(getUserPrivacySettings(currentUser))
    setBlockedUsers(getBlockedUsersList(currentUser))
  }, [currentUser?.id, currentUser?.details])

  useEffect(() => {
    const onBlockedChange = (e) => {
      if (e?.detail?.blockedUsers) setBlockedUsers(e.detail.blockedUsers)
    }
    window.addEventListener('bhnl-blocked-users-changed', onBlockedChange)
    return () => window.removeEventListener('bhnl-blocked-users-changed', onBlockedChange)
  }, [])

  const handlePrivacyToggle = async (key) => {
    const nextPrivacy = { ...privacySettings, [key]: !privacySettings[key] }
    setPrivacySettings(nextPrivacy)
    if (!currentUser?.id) return

    const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', currentUser.id).maybeSingle()
    const updatedDetails = { ...(freshProf?.details || currentUser?.details || {}), privacy: nextPrivacy }
    await supabase.from('profiles').update({ details: updatedDetails }).eq('id', currentUser.id)
    if (setCurrentUser) {
      setCurrentUser({ ...currentUser, details: updatedDetails })
    }
  }

  const handleUnblockUser = async (targetId) => {
    const res = await unblockUserOnProfile(supabase, currentUser, targetId)
    if (res.ok) {
      setBlockedUsers(res.blockedUsers)
      if (setCurrentUser && res.updatedDetails) {
        setCurrentUser({ ...currentUser, details: res.updatedDetails })
      }
    } else {
      alert(res.message || 'Could not unblock user.')
    }
  }

  const handleThemeModeChange = async (targetMode) => {
    const nextMode = targetMode === 'light' || targetMode === 'dark'
      ? targetMode
      : (themeMode === 'dark' ? 'light' : 'dark')

    setThemeMode(nextMode)
    localStorage.setItem('bhnl_theme_mode', nextMode)
    document.documentElement.setAttribute('data-theme', nextMode)
    window.dispatchEvent(new CustomEvent('bhnl-theme-change', { detail: nextMode }))

    if (currentUser?.id) {
      const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', currentUser.id).maybeSingle()
      const updatedDetails = { ...(freshProf?.details || currentUser?.details || {}), theme_mode: nextMode }
      await supabase.from('profiles').update({ details: updatedDetails }).eq('id', currentUser.id)
      if (setCurrentUser) {
        setCurrentUser({ ...currentUser, details: updatedDetails })
      }
    }
  }

  const handleSaveName = async () => {
    setSaveStatus('saving')
    const { error } = await supabase.from('profiles').update({ username: editName }).eq('id', currentUser.id)
    if (!error) {
      setCurrentUser({ ...currentUser, username: editName })
      setSaveStatus('success')
      setTimeout(() => setSaveStatus(null), 2500)
    } else {
      setSaveStatus('error')
      setTimeout(() => setSaveStatus(null), 2500)
    }
  }

  const handleSignOut = async () => {
    if (!window.confirm('Sign out of BHNL?')) return
    await supabase.auth.signOut()
    window.location.href = '/'
  }

  const handleDeleteAccount = async () => {
    if (!window.confirm('Permanently delete your account? This cannot be undone.')) return
    if (!window.confirm('FINAL WARNING — all your data will be erased. Continue?')) return
    try {
      const { error } = await supabase.rpc('delete_user')
      if (error) throw error
      localStorage.removeItem('bhnl_location_enabled')
      localStorage.removeItem('bhnl_camera_enabled')
      localStorage.removeItem('bhnl_notifications_enabled')
      await supabase.auth.signOut()
      window.location.href = '/'
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  const handleLocationToggle = () => {
    if (!locationEnabled) {
      if (!navigator.geolocation) return alert('Location services not supported.')
      navigator.geolocation.getCurrentPosition(
        async pos => {
          const { latitude, longitude } = pos.coords
          const { error } = await supabase.from('profiles').update({ current_lat: latitude, current_lng: longitude, last_active: new Date().toISOString() }).eq('id', currentUser.id)
          if (error) { alert('Error: ' + error.message); return }
          setLocationEnabled(true)
          localStorage.setItem('bhnl_location_enabled', 'true')
        },
        err => alert('Location denied: ' + err.message),
        { enableHighAccuracy: true, timeout: 10000 }
      )
    } else {
      supabase.from('profiles').update({ current_lat: null, current_lng: null }).eq('id', currentUser.id).then(({ error }) => {
        if (error) { alert('Error: ' + error.message); return }
        setLocationEnabled(false)
        localStorage.setItem('bhnl_location_enabled', 'false')
      })
    }
  }

  const handleCameraToggle = async () => {
    if (!cameraEnabled) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return alert('Camera access is not supported on this browser or requires a secure (HTTPS) connection.')
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        })
        // Immediately stop the test stream so the camera hardware indicator turns off right away
        stream.getTracks().forEach(t => t.stop())

        setCameraEnabled(true)
        localStorage.setItem('bhnl_camera_enabled', 'true')
        localStorage.setItem('bhnl_camera_prompted', 'true')

        if (currentUser?.id) {
          const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', currentUser.id).maybeSingle()
          const updatedDetails = { ...(freshProf?.details || currentUser?.details || {}), camera_enabled: true }
          await supabase.from('profiles').update({ details: updatedDetails }).eq('id', currentUser.id)
          if (setCurrentUser) setCurrentUser({ ...currentUser, details: updatedDetails })
        }
      } catch (err) {
        alert('Camera permission denied or unavailable. Please allow Camera access in your browser or device settings to use the In-App QR Scanner.')
      }
    } else {
      setCameraEnabled(false)
      localStorage.setItem('bhnl_camera_enabled', 'false')
      if (currentUser?.id) {
        const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', currentUser.id).maybeSingle()
        const updatedDetails = { ...(freshProf?.details || currentUser?.details || {}), camera_enabled: false }
        await supabase.from('profiles').update({ details: updatedDetails }).eq('id', currentUser.id)
        if (setCurrentUser) setCurrentUser({ ...currentUser, details: updatedDetails })
      }
    }
  }

  const handleNotificationToggle = async () => {
    if (!notificationsEnabled) {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        return alert('Push notifications are not supported on this browser or device.');
      }

      try {
        // 1. Register Service Worker
        const registration = await navigator.serviceWorker.register('/sw.js');
        
        // 2. Request Permission
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          return alert('Permission denied. Enable notifications in your browser settings.');
        }

        // 3. Subscribe to Push Manager using VAPID Public Key
        const vapidPublicKey = "BNeg_3KMEI61ocz7ftfF2dj9YiAhAzlQLb4EBYFevjZIEO1xjmiFWuMh6fPAm8MvyB_aPuuDEALPa-mEkLr89hc";
        const convertedKey = urlBase64ToUint8Array(vapidPublicKey);

        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: convertedKey
        });

        const subJson = subscription.toJSON();

        // 4. Save Subscription to Supabase
        const { error } = await supabase.from('user_push_subscriptions').upsert({
          user_id: currentUser.id,
          endpoint: subJson.endpoint,
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth
        }, { onConflict: 'endpoint' });

        if (error) throw error;

        setNotificationsEnabled(true);
        localStorage.setItem('bhnl_notifications_enabled', 'true');
        alert('Push notifications enabled for this device!');

      } catch (err) {
        alert('Failed to enable push notifications: ' + err.message);
      }
    } else {
      // Unsubscribe device
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg) {
          const sub = await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe();
        }
      }
      setNotificationsEnabled(false);
      localStorage.setItem('bhnl_notifications_enabled', 'false');
    }
  }

  const handleEmailNotificationToggle = async () => {
    const nextState = !emailNotificationsEnabled
    setEmailNotificationsEnabled(nextState)
    localStorage.setItem('bhnl_email_notifications_enabled', String(nextState))

    const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', currentUser.id).maybeSingle()
    const updatedDetails = { ...(freshProf?.details || currentUser?.details || {}), email_notifications: nextState }
    const { error } = await supabase
      .from('profiles')
      .update({ email_notifications: nextState, details: updatedDetails })
      .eq('id', currentUser.id)

    if (error) {
      // Fallback if the email_notifications column hasn't been added via SQL yet
      await supabase
        .from('profiles')
        .update({ details: updatedDetails })
        .eq('id', currentUser.id)
    }

    if (setCurrentUser) {
      setCurrentUser({ ...currentUser, email_notifications: nextState, details: updatedDetails })
    }
  }

  const StatusPill = () => {
    if (!saveStatus) return null
    const cfg = {
      saving: { bg: 'rgba(79,140,255,0.12)', border: 'rgba(79,140,255,0.3)', text: '#4f8cff', label: 'Saving…' },
      success: { bg: 'rgba(52,211,153,0.12)', border: 'rgba(52,211,153,0.3)', text: '#34d399', label: '✓ Saved' },
      error: { bg: 'rgba(245,85,122,0.12)', border: 'rgba(245,85,122,0.3)', text: '#f5557a', label: 'Error saving' },
    }[saveStatus]
    return (
      <span
        className="text-[10px] font-semibold px-2.5 py-1 rounded-lg"
        style={{ background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.text, fontFamily: 'Inter, sans-serif' }}
      >
        {cfg.label}
      </span>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 pb-32 animate-fade-in-up space-y-4">

      {/* Page title */}
      <div className="mb-2">
        <h1
          className="text-2xl font-extrabold text-white/90"
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", letterSpacing: '-0.02em' }}
        >
          Settings
        </h1>
        <p className="text-xs text-white/30 mt-1" style={{ fontFamily: 'Inter, sans-serif' }}>
          Manage your account, permissions, and preferences
        </p>
      </div>

      {/* Profile */}
      <Section title="Profile" accent="#4f8cff">
        <div className="flex items-center gap-3 mb-1">
          <img
            src={currentUser?.profile_pic || `https://api.dicebear.com/7.x/bottts/svg?seed=${currentUser?.username}`}
            className="w-10 h-10 rounded-xl object-cover flex-shrink-0"
            style={{ border: '2px solid rgba(79,140,255,0.3)' }}
            alt=""
          />
          <div>
            <p className="text-sm font-semibold text-white/80" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>{currentUser?.username}</p>
            <p className="text-[11px] text-white/30" style={{ fontFamily: 'Inter, sans-serif' }}>{currentUser?.email}</p>
          </div>
        </div>

        <div>
          <label className="text-[10px] font-semibold uppercase tracking-wider text-white/30 block mb-1.5" style={{ fontFamily: 'Inter, sans-serif' }}>
            Username
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={editName}
              onChange={e => setEditName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSaveName()}
              className="flex-1 px-3 py-2.5 text-sm text-white/80 rounded-xl outline-none transition-all duration-200"
              style={{
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                fontFamily: 'Inter, sans-serif',
              }}
              onFocus={e => e.target.style.borderColor = 'rgba(79,140,255,0.4)'}
              onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.1)'}
            />
            <button
              onClick={handleSaveName}
              disabled={saveStatus === 'saving' || !editName.trim()}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 disabled:opacity-40"
              style={{
                background: 'linear-gradient(135deg, #4f8cff, #2463d4)',
                color: '#fff',
                fontFamily: 'Inter, sans-serif',
                boxShadow: '0 2px 8px rgba(79,140,255,0.25)',
              }}
            >
              Save
            </button>
          </div>
          <div className="mt-2 h-5 flex items-center">
            <StatusPill />
          </div>
        </div>
      </Section>

      {/* Appearance */}
      <Section title="Appearance" accent="#a855f7">
        <div className="grid grid-cols-2 gap-2.5 mb-1">
          <button
            type="button"
            onClick={() => handleThemeModeChange('dark')}
            className="p-3.5 rounded-xl text-left transition-all duration-200 flex items-center gap-3"
            style={{
              background: themeMode === 'dark' ? 'rgba(79,140,255,0.16)' : 'rgba(255,255,255,0.04)',
              border: themeMode === 'dark' ? '1px solid rgba(79,140,255,0.5)' : '1px solid rgba(255,255,255,0.08)',
              boxShadow: themeMode === 'dark' ? '0 4px 16px rgba(79,140,255,0.2)' : 'none',
            }}
          >
            <span className="text-xl">🌙</span>
            <div>
              <p className="text-xs font-bold text-white/90" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                Dark Mode
              </p>
              <p className="text-[10px] text-white/40" style={{ fontFamily: 'Inter, sans-serif' }}>
                Default + Moonshower
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleThemeModeChange('light')}
            className="p-3.5 rounded-xl text-left transition-all duration-200 flex items-center gap-3"
            style={{
              background: themeMode === 'light' ? 'rgba(79,140,255,0.16)' : 'rgba(255,255,255,0.04)',
              border: themeMode === 'light' ? '1px solid rgba(79,140,255,0.5)' : '1px solid rgba(255,255,255,0.08)',
              boxShadow: themeMode === 'light' ? '0 4px 16px rgba(79,140,255,0.2)' : 'none',
            }}
          >
            <span className="text-xl">🌅</span>
            <div>
              <p className="text-xs font-bold text-white/90" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                Light Mode
              </p>
              <p className="text-[10px] text-white/40" style={{ fontFamily: 'Inter, sans-serif' }}>
                Sunset Gradient • No Stars
              </p>
            </div>
          </button>
        </div>

        <Toggle
          id="light-mode-toggle"
          checked={themeMode === 'light'}
          onChange={() => handleThemeModeChange()}
          label="Light Mode (Sunset)"
          description="Switch from the default Dark Mode to a warm sunset gradient palette with dark text and disable the Moonshower animated background."
        />
      </Section>

      {/* Permissions */}
      <Section title="Permissions" accent="#22d4c8">
        <Toggle
          id="location"
          checked={locationEnabled}
          onChange={handleLocationToggle}
          label="Location Services"
          description="Show your position on the map and enable nearby venue discovery."
        />
        <Toggle
          id="camera-access"
          checked={cameraEnabled}
          onChange={handleCameraToggle}
          label="Camera Access (QR Scanner)"
          description="Allow local-only camera scanning for friend VibeCodes, venue/event check-ins, and BHNL Receipt Hub rewards."
        />
        <Toggle
          id="notifications"
          checked={notificationsEnabled}
          onChange={handleNotificationToggle}
          label="Push Notifications"
          description="Get alerted when your turn is up on stage or you receive a message."
        />
        <Toggle
          id="email-notifications"
          checked={emailNotificationsEnabled}
          onChange={handleEmailNotificationToggle}
          label="Email Notification Digests"
          description="Receive compressed email summaries of your app alerts, sent no sooner than once every 4 hours."
        />
      </Section>

      {/* Privacy & Safety */}
      <Section title="Privacy & Safety" accent="#f5557a">
        <Toggle
          id="privacy-private-profile"
          checked={privacySettings.private_profile}
          onChange={() => handlePrivacyToggle('private_profile')}
          label="Private Profile"
          description="Only connected friends can view your status, songbook, setlists, and profile details."
        />
        <Toggle
          id="privacy-hide-full-name"
          checked={privacySettings.hide_full_name}
          onChange={() => handlePrivacyToggle('hide_full_name')}
          label="Hide Real / Full Name"
          description="Keep your real name hidden on your public profile (only your Stage Name is shown)."
        />
        <Toggle
          id="privacy-hide-checkin"
          checked={privacySettings.hide_checkin_status}
          onChange={() => handlePrivacyToggle('hide_checkin_status')}
          label="Hide Live Check-In & Public Visit Posts"
          description="Hide your Current Check-In badge and stop auto-posting venue visits to the Public Feed (you still earn L$)."
        />

        {/* Blocked Users List */}
        <div
          className="p-4 rounded-xl space-y-2.5"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-white/80" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
              Blocked Users ({blockedUsers.length})
            </p>
            <span className="text-[10px] uppercase tracking-wider text-white/35 font-semibold">
              Hidden from Feed &amp; Comments
            </span>
          </div>

          {blockedUsers.length === 0 ? (
            <p className="text-[11px] text-white/35 italic">You have not blocked any users.</p>
          ) : (
            <div className="space-y-2">
              {blockedUsers.map(u => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/40 border border-white/10"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{u.username || 'User'}</p>
                    {u.blocked_at && (
                      <p className="text-[10px] text-white/35">
                        Blocked {new Date(u.blocked_at).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblockUser(u.id)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-emerald-600/30 border border-white/15 hover:border-emerald-400/40 text-[10px] font-bold uppercase tracking-wider text-white transition-colors"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      {/* Legal, Privacy & User Agreements */}
      <Section title="Legal, Privacy & User Agreements" accent="#60a5fa">
        <div
          className="p-3.5 rounded-xl flex items-center justify-between gap-3"
          style={{ background: 'rgba(52,211,153,0.07)', border: '1px solid rgba(52,211,153,0.22)' }}
        >
          <div>
            <p className="text-xs font-bold text-emerald-300" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
              {hasUserAcceptedCurrentLegal(currentUser)
                ? `✓ All User Agreements Accepted (v${CURRENT_LEGAL_VERSION})`
                : '⚠️ Agreement Pending'}
            </p>
            <p className="text-[10px] text-white/45 mt-0.5" style={{ fontFamily: 'Inter, sans-serif' }}>
              {currentUser?.details?.legal_acceptance?.accepted_at
                ? `Signed on ${new Date(currentUser.details.legal_acceptance.accepted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                : 'Terms of Service, Privacy Policy, Community Rules, Safety Waiver & Virtual Currency Terms'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setViewingLegalDocId('tos')}
            className="px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600 hover:text-white transition-all flex-shrink-0"
          >
            View All
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          {LEGAL_DOCUMENTS.map(doc => (
            <button
              key={doc.id}
              type="button"
              onClick={() => setViewingLegalDocId(doc.id)}
              className="p-3 rounded-xl text-left transition-all flex items-center justify-between gap-2 hover:bg-white/[0.07]"
              style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-base">{doc.icon}</span>
                <span className="text-xs font-semibold text-white/80 truncate" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                  {doc.shortTitle}
                </span>
              </div>
              <span className="text-[10px] text-blue-400 font-bold uppercase tracking-wider flex-shrink-0">
                Read →
              </span>
            </button>
          ))}
        </div>
      </Section>

      {/* Account */}
      <Section title="Account" accent="#f5c542">
        <div className="px-1 py-0.5">
          <p className="text-[11px] text-white/30" style={{ fontFamily: 'Inter, sans-serif' }}>
            Signed in as <span className="text-white/60 font-medium">{currentUser?.email}</span>
          </p>
          <p className="text-[11px] text-white/30 mt-0.5" style={{ fontFamily: 'Inter, sans-serif' }}>
            Role: <span className="text-white/60 font-medium">{currentUser?.account_type}</span>
          </p>
        </div>

        <button
          onClick={handleSignOut}
          className="w-full py-3 rounded-xl text-sm font-semibold transition-all duration-150"
          style={{
            background: 'rgba(245,197,66,0.08)',
            border: '1px solid rgba(245,197,66,0.2)',
            color: 'rgba(245,197,66,0.85)',
            fontFamily: 'Inter, sans-serif',
          }}
        >
          Sign Out
        </button>
      </Section>

      {/* Danger zone */}
      <Section title="Danger Zone" accent="#f5557a">
        <p className="text-[11px] text-white/30 leading-relaxed px-1" style={{ fontFamily: 'Inter, sans-serif' }}>
          Permanently deletes your profile, all points, and vault contents. This cannot be reversed.
        </p>
        <button
          onClick={handleDeleteAccount}
          className="w-full py-3 rounded-xl text-sm font-semibold transition-all duration-150"
          style={{
            background: 'rgba(245,85,122,0.08)',
            border: '1px solid rgba(245,85,122,0.2)',
            color: 'rgba(245,85,122,0.8)',
            fontFamily: 'Inter, sans-serif',
          }}
        >
          Permanently Delete Account
        </button>
      </Section>

      {viewingLegalDocId && (
        <LegalDocumentsViewer
          initialDocId={viewingLegalDocId}
          onClose={() => setViewingLegalDocId(null)}
        />
      )}
    </div>
  )
}
