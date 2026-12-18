import React, { useState, useEffect, useRef, useCallback } from 'react'
import jsQR from 'jsqr'
import { supabase } from './supabaseClient'
import { toast } from './GlobalToast'
import {
  parseBHNLQrPayload,
  redeemReceiptCode,
  awardLifestylePoints,
  applyXpProgressToDetails
} from './utils'

export default function VibeCode({
  session,
  currentUser,
  onClose,
  onViewEntity,
  onOpenEntity,
  onNavigateTab,
  onProfileUpdate
}) {
  const [activeTab, setActiveTab] = useState('display') // 'display' | 'scan'
  const [profile, setProfile] = useState(currentUser || null)

  // Camera & Scanner state
  const [cameraPermissionGranted, setCameraPermissionGranted] = useState(() => {
    const local = localStorage.getItem('bhnl_camera_enabled')
    if (local !== null) return local === 'true'
    return currentUser?.details?.camera_enabled === true
  })
  const [scannerStatus, setScannerStatus] = useState('idle') // 'idle' | 'prompt' | 'starting' | 'scanning' | 'processing' | 'result' | 'error'
  const [facingMode, setFacingMode] = useState('environment')
  const [cameraError, setCameraError] = useState('')
  const [manualCode, setManualCode] = useState('')
  const [scanResult, setScanResult] = useState(null) // { ok, kind, title, subtitle, details[], extra }

  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(null)
  const isProcessingRef = useRef(false)
  const lastScanTimeRef = useRef(0)

  useEffect(() => {
    if (currentUser) {
      setProfile(currentUser)
      return
    }
    if (!session?.user?.id) return
    supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setProfile(data)
      })
  }, [session?.user?.id, currentUser])

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try { track.stop() } catch {}
      })
      streamRef.current = null
    }
    if (videoRef.current) {
      try { videoRef.current.srcObject = null } catch {}
    }
  }, [])

  // Ensure camera hardware shuts off cleanly on unmount or tab switch
  useEffect(() => {
    return () => stopCamera()
  }, [stopCamera])

  const handleClose = useCallback(() => {
    stopCamera()
    onClose()
  }, [stopCamera, onClose])

  const generateQRUrl = () => {
    if (!profile) return ''
    const baseUrl = window.location.origin
    return `${baseUrl}/?connect=${profile.id}`
  }

  const persistCameraPermission = async (enabled) => {
    localStorage.setItem('bhnl_camera_enabled', String(enabled))
    localStorage.setItem('bhnl_camera_prompted', 'true')
    setCameraPermissionGranted(enabled)
    const uid = profile?.id || session?.user?.id
    if (uid) {
      try {
        const { data: freshProf } = await supabase.from('profiles').select('details').eq('id', uid).maybeSingle()
        const updatedDetails = { ...(freshProf?.details || profile?.details || {}), camera_enabled: enabled }
        await supabase.from('profiles').update({ details: updatedDetails }).eq('id', uid)
        if (onProfileUpdate) onProfileUpdate({ details: updatedDetails })
      } catch {}
    }
  }

  // Handle a decoded QR string or manually entered code
  const processScannedValue = useCallback(async (rawValue) => {
    if (isProcessingRef.current) return
    const text = String(rawValue || '').trim()
    if (!text) return

    isProcessingRef.current = true
    stopCamera()
    setScannerStatus('processing')
    setScanResult(null)

    const activeUser = profile || currentUser || (session?.user?.id ? { id: session.user.id, username: session.user.email?.split('@')[0] || 'Member', account_type: 'Regular' } : null)
    const parsed = parseBHNLQrPayload(text)

    try {
      // 1. BHNL Receipt Hub QR Code -> Confirm Account, Credit 4 L$/$1 + Venue Visit + Notifications
      if (parsed.type === 'receipt') {
        const res = await redeemReceiptCode(supabase, activeUser, parsed.code)
        if (res.ok) {
          if (onProfileUpdate && typeof res.newTotalLp === 'number') {
            onProfileUpdate({ lifestyle_points: res.newTotalLp })
          }
          setScanResult({
            ok: true,
            kind: 'receipt',
            title: 'Receipt Rewards Applied!',
            subtitle: res.venueName,
            code: parsed.code,
            billTotal: `$${Number(res.subtotalUsd || 0).toFixed(2)}`,
            billPoints: res.billPoints,
            visitPoints: res.visitPoints,
            totalEarned: res.totalEarned,
            leveledUp: res.leveledUp,
            nextLevel: res.nextLevel,
            message: 'Points have been added to your BHNL account and your in-app & email confirmation has been sent.'
          })
          toast.success(`+${res.totalEarned} L$ deposited from ${res.venueName}!`)
        } else {
          setScanResult({
            ok: false,
            kind: 'receipt',
            title: res.reason === 'already_redeemed' ? 'Already Redeemed' : 'Receipt Not Applied',
            subtitle: parsed.code,
            message: res.message || 'Could not redeem this receipt code.'
          })
        }
        setScannerStatus('result')
        isProcessingRef.current = false
        return
      }

      // 2. Friend VibeCode QR (?connect=<userId>)
      if (parsed.type === 'connect') {
        if (!activeUser?.id) {
          setScanResult({
            ok: false,
            kind: 'connect',
            title: 'Sign In Required',
            message: 'Sign in with a valid BHNL account to connect with friends.'
          })
          setScannerStatus('result')
          isProcessingRef.current = false
          return
        }

        if (parsed.userId === activeUser.id) {
          setScanResult({
            ok: false,
            kind: 'connect',
            title: "That's Your Own VibeCode!",
            message: 'Scan another member’s VibeCode to connect as friends.'
          })
          setScannerStatus('result')
          isProcessingRef.current = false
          return
        }

        const { data: targetProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', parsed.userId)
          .maybeSingle()

        if (!targetProfile) {
          setScanResult({
            ok: false,
            kind: 'connect',
            title: 'Member Not Found',
            message: 'We could not locate that BHNL member profile.'
          })
          setScannerStatus('result')
          isProcessingRef.current = false
          return
        }

        const { data: existing } = await supabase
          .from('connections')
          .select('id')
          .eq('follower_id', activeUser.id)
          .eq('target_id', parsed.userId)
          .maybeSingle()

        let bonusAwarded = 0
        if (!existing) {
          await supabase.from('connections').insert([
            { follower_id: activeUser.id, target_id: parsed.userId, connection_type: 'friend' },
            { follower_id: parsed.userId, target_id: activeUser.id, connection_type: 'friend' }
          ])
          const reward = await awardLifestylePoints(supabase, activeUser.id, 40, {
            title: 'New Friend Connection!',
            guardKey: `friend_${parsed.userId}`
          })
          bonusAwarded = reward?.awarded || 0
        }

        toast.success(
          existing
            ? `Viewing ${targetProfile.username}'s profile!`
            : `Connected with ${targetProfile.username}!${bonusAwarded > 0 ? ` +${bonusAwarded} L$` : ''}`
        )
        handleClose()
        if (onOpenEntity) {
          onOpenEntity(targetProfile)
        } else if (onViewEntity) {
          onViewEntity(targetProfile.username)
        }
        isProcessingRef.current = false
        return
      }

      // 3. KSocial Stage QR (?join=<sessionId>)
      if (parsed.type === 'ksocial') {
        localStorage.setItem('bhnl_joined_session', parsed.sessionId)
        toast.success('Joining KSocial Session!')
        handleClose()
        if (onNavigateTab) onNavigateTab('KSocial')
        else window.location.href = `/?tab=KSocial&join=${encodeURIComponent(parsed.sessionId)}`
        isProcessingRef.current = false
        return
      }

      // 4. Venue Check-In QR (?checkin=<venueName> or ?venue=<venueName>)
      if (parsed.type === 'venue') {
        const venueName = parsed.venueName
        let earnedVisitLp = 0

        if (activeUser?.id && activeUser.account_type !== 'Temp/Guest') {
          const { data: linkData, error: linkErr } = await supabase.rpc('link_venue', {
            p_user_id: activeUser.id,
            p_username: activeUser.username || 'Member',
            p_venue_name: venueName
          })
          if (!linkErr && Number(linkData) > 0) {
            earnedVisitLp = Number(linkData)
            const { data: freshProf } = await supabase
              .from('profiles')
              .select('id, lifestyle_points, details')
              .eq('id', activeUser.id)
              .maybeSingle()
            if (freshProf) {
              const baselineProf = {
                ...freshProf,
                lifestyle_points: Math.max(0, Number(freshProf.lifestyle_points || 0) - earnedVisitLp)
              }
              const xpRes = applyXpProgressToDetails(baselineProf, earnedVisitLp)
              await supabase.from('profiles').update({ details: xpRes.details }).eq('id', activeUser.id)
              if (onProfileUpdate) onProfileUpdate({ lifestyle_points: freshProf.lifestyle_points, details: xpRes.details })
            }
          }
          await supabase.from('venue_checkins').insert([{ user_id: activeUser.id, venue_name: venueName }]).then(() => {}).catch(() => {})
          if (earnedVisitLp > 0) {
            await supabase.from('notifications').insert([{
              user_id: activeUser.id,
              title: '📍 Venue Check-In!',
              content: `You checked into ${venueName} via QR Scanner and earned +${earnedVisitLp} L$!`
            }]).then(() => {}).catch(() => {})
          }
        }

        setScanResult({
          ok: true,
          kind: 'venue',
          title: 'Venue Checked In!',
          subtitle: venueName,
          totalEarned: earnedVisitLp,
          venueName,
          message: earnedVisitLp > 0
            ? `Your visit to ${venueName} has been logged and +${earnedVisitLp} L$ was added to your account.`
            : `Your visit to ${venueName} has been logged!`
        })
        setScannerStatus('result')
        isProcessingRef.current = false
        return
      }

      // 5. Event QR (?event=<id>)
      if (parsed.type === 'event') {
        toast.success('Opening Event Calendar!')
        handleClose()
        if (onNavigateTab) onNavigateTab('Events')
        isProcessingRef.current = false
        return
      }

      // 6. Unrecognized QR code
      setScanResult({
        ok: false,
        kind: 'unknown',
        title: 'Unrecognized QR Code',
        subtitle: text.length > 72 ? `${text.slice(0, 72)}…` : text,
        message: 'This QR code is not a recognized Black Hills Nightlife VibeCode, Venue, KSocial, or Receipt code.'
      })
      setScannerStatus('result')
    } catch (err) {
      setScanResult({
        ok: false,
        kind: 'error',
        title: 'Scan Processing Error',
        message: err?.message || 'Something went wrong while processing that code.'
      })
      setScannerStatus('result')
    } finally {
      isProcessingRef.current = false
    }
  }, [profile, currentUser, stopCamera, handleClose, onOpenEntity, onViewEntity, onNavigateTab, onProfileUpdate])

  // Start live camera stream & QR decode loop
  const startCameraScanner = useCallback(async (requestedFacing = facingMode) => {
    stopCamera()
    setCameraError('')
    setScanResult(null)

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is unavailable on this browser or requires an HTTPS connection. You can still type a code manually below.')
      setScannerStatus('error')
      return
    }

    setScannerStatus('starting')

    try {
      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        })
      } catch {
        // Fallback to any available camera if rear camera constraint fails on desktop/older phones
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      }

      streamRef.current = stream
      await persistCameraPermission(true)

      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.setAttribute('playsinline', 'true')
        await videoRef.current.play()
      }

      setScannerStatus('scanning')

      // Optional native BarcodeDetector fast-path (Chrome/Android) + universal jsQR fallback (iOS Safari/Desktop)
      let nativeDetector = null
      if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
        try {
          nativeDetector = new window.BarcodeDetector({ formats: ['qr_code'] })
        } catch {
          nativeDetector = null
        }
      }

      const scanFrame = async (timestamp) => {
        if (!streamRef.current || isProcessingRef.current) return

        const video = videoRef.current
        if (video && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
          // Throttle decoding to ~10 frames/sec to stay super smooth and cool on mobile
          if (timestamp - lastScanTimeRef.current >= 95) {
            lastScanTimeRef.current = timestamp

            // Fast path: native BarcodeDetector
            if (nativeDetector) {
              try {
                const barcodes = await nativeDetector.detect(video)
                if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
                  processScannedValue(barcodes[0].rawValue)
                  return
                }
              } catch {
                nativeDetector = null
              }
            }

            // Universal path: Canvas + jsQR
            const canvas = canvasRef.current
            if (canvas) {
              const scale = Math.min(1, 640 / video.videoWidth)
              const w = Math.floor(video.videoWidth * scale)
              const h = Math.floor(video.videoHeight * scale)
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w
                canvas.height = h
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h)
                const imgData = ctx.getImageData(0, 0, w, h)
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' })
                if (decoded && decoded.data) {
                  processScannedValue(decoded.data)
                  return
                }
              }
            }
          }
        }

        if (streamRef.current) {
          rafRef.current = requestAnimationFrame(scanFrame)
        }
      }

      rafRef.current = requestAnimationFrame(scanFrame)
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
      if (denied) {
        await persistCameraPermission(false)
        setCameraError('Camera permission was denied. Enable Camera access in your browser/device settings or in BHNL Settings → Permissions, or enter a code manually below.')
      } else {
        setCameraError(err?.message || 'Unable to access camera. Check if another app is using it or enter a code manually below.')
      }
      setScannerStatus('error')
    }
  }, [facingMode, stopCamera, processScannedValue])

  // Switch between Display and Scanner tabs
  const handleTabSwitch = (nextTab) => {
    setActiveTab(nextTab)
    setScanResult(null)
    setCameraError('')
    if (nextTab === 'display') {
      stopCamera()
      setScannerStatus('idle')
    } else {
      // Check if Camera permissions have already been granted before auto-starting
      if (cameraPermissionGranted) {
        startCameraScanner(facingMode)
      } else {
        setScannerStatus('prompt')
      }
    }
  }

  const handleFlipCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(nextFacing)
    if (scannerStatus === 'scanning' || scannerStatus === 'starting') {
      startCameraScanner(nextFacing)
    }
  }

  const handleManualSubmit = (e) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    processScannedValue(manualCode.trim())
    setManualCode('')
  }

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in"
    >
      <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] bg-blue-600/20 blur-[100px] rounded-full pointer-events-none"></div>

      <div
        onClick={e => e.stopPropagation()}
        className="bg-[#090812] border-2 border-blue-500/35 w-full max-w-md rounded-3xl overflow-hidden shadow-[0_0_44px_rgba(59,130,246,0.25)] relative z-10 flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-4 border-b border-gray-800 flex justify-between items-center bg-black/60">
          <div>
            <h2 className="text-3xl font-['Bebas_Neue'] text-blue-400 tracking-wider leading-none">VIBE CODE</h2>
            <p className="text-[10px] text-gray-400 uppercase tracking-widest mt-0.5">
              Connect • Check In • Scan Receipts
            </p>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-8 h-8 rounded-full flex items-center justify-center transition-colors"
            aria-label="Close VibeCode"
          >
            ✕
          </button>
        </div>

        {/* Dual-Mode Segmented Switcher */}
        <div className="px-4 pt-3 pb-2 bg-black/30 border-b border-white/[0.06]">
          <div className="grid grid-cols-2 gap-1.5 bg-white/[0.04] p-1 rounded-2xl border border-white/[0.07]">
            <button
              type="button"
              onClick={() => handleTabSwitch('display')}
              className={`py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'display'
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_0_16px_rgba(59,130,246,0.4)]'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span>🪪</span>
              <span>My VibeCode</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('scan')}
              className={`py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'scan'
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_16px_rgba(34,212,200,0.4)]'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span>📷</span>
              <span>QR Scanner</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto flex flex-col items-center w-full">
          {activeTab === 'display' ? (
            !profile ? (
              <div className="py-12">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center space-y-5 w-full">
                <div className="bg-white p-4 rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)]">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(generateQRUrl())}&color=090812&bgcolor=ffffff`}
                    alt="My Vibe Code"
                    className="w-52 h-52"
                  />
                </div>

                <div>
                  <h4 className="text-3xl font-['Bebas_Neue'] text-blue-400 tracking-wider">{profile.username}</h4>
                  <p className="text-xs text-gray-400 mt-1">
                    Have a friend scan this with their BHNL QR Scanner or phone camera to connect (+40 L$).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleTabSwitch('scan')}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-bold uppercase tracking-widest shadow-[0_0_20px_rgba(34,212,200,0.3)] transition-all flex items-center justify-center gap-2"
                >
                  <span>📷</span>
                  <span>Switch to In-App QR Scanner</span>
                </button>

                <div className="w-full bg-gray-900/60 border border-gray-800 rounded-2xl p-4 text-left">
                  <h5 className="text-gray-400 font-bold uppercase tracking-widest text-[10px] mb-2">
                    What You Can Scan in BHNL:
                  </h5>
                  <ul className="text-xs text-gray-300 space-y-1.5">
                    <li>🤝 <strong>Friend VibeCodes</strong> — Connect instantly &amp; earn +40 L$</li>
                    <li>🧾 <strong>BHNL Receipt Hub QR</strong> — Earn 4 L$ per $1 spent + Venue Visit</li>
                    <li>📍 <strong>Venue &amp; Event QR</strong> — Instant check-ins &amp; event info</li>
                    <li>🎤 <strong>KSocial Stage QR</strong> — Jump right into live karaoke queues</li>
                  </ul>
                </div>
              </div>
            )
          ) : (
            /* ── IN-APP QR CODE SCANNER TAB ── */
            <div className="w-full space-y-4">
              {/* Hidden offscreen canvas for universal jsQR frame decoding */}
              <canvas ref={canvasRef} className="hidden" />

              {/* First-Launch Camera Permission Prompt */}
              {scannerStatus === 'prompt' && (
                <div className="bg-gradient-to-b from-blue-950/40 to-black/70 border border-cyan-500/35 rounded-2xl p-5 text-center space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-3xl shadow-[0_0_24px_rgba(34,212,200,0.25)]">
                    📷
                  </div>
                  <div>
                    <h3 className="text-2xl font-['Bebas_Neue'] text-white tracking-wider">
                      Enable Camera for QR Scanner
                    </h3>
                    <p className="text-xs text-gray-300 mt-1.5 leading-relaxed">
                      Allow Black Hills Nightlife to use your device camera to scan friend VibeCodes, check into venues &amp; events, join KSocial stages, and claim <strong className="text-cyan-300">BHNL Receipt Rewards (4 L$ per $1)</strong>.
                    </p>
                  </div>
                  <div className="bg-black/50 border border-white/10 rounded-xl p-3 text-left text-[11px] text-gray-400 leading-relaxed">
                    🔒 <strong className="text-gray-200">Privacy First:</strong> Scanning runs 100% locally on your device. Video is never recorded or uploaded. You can change Camera permissions anytime in <strong className="text-gray-200">Settings → Permissions</strong>.
                  </div>
                  <button
                    type="button"
                    onClick={() => startCameraScanner(facingMode)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-bold uppercase tracking-widest shadow-[0_0_20px_rgba(34,212,200,0.35)] transition-all"
                  >
                    Allow Camera &amp; Start Scanner
                  </button>
                </div>
              )}

              {/* Live Camera Viewfinder */}
              {(scannerStatus === 'starting' || scannerStatus === 'scanning') && (
                <div className="space-y-3">
                  <div className="relative w-full aspect-square max-h-[300px] rounded-2xl overflow-hidden bg-black border-2 border-cyan-500/50 shadow-[0_0_25px_rgba(34,212,200,0.2)]">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />

                    {/* Neon Viewfinder Reticle */}
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div className="w-52 h-52 relative">
                        <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-cyan-400 rounded-tl-xl" />
                        <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-cyan-400 rounded-tr-xl" />
                        <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-cyan-400 rounded-bl-xl" />
                        <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-cyan-400 rounded-br-xl" />
                        <div className="absolute left-2 right-2 top-1/2 h-0.5 bg-cyan-400/80 shadow-[0_0_12px_#22d4c8] animate-pulse" />
                      </div>
                    </div>

                    {scannerStatus === 'starting' && (
                      <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-2">
                        <div className="w-8 h-8 border-4 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                        <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-300">
                          Starting Camera…
                        </p>
                      </div>
                    )}

                    {/* Flip Camera Pill */}
                    <button
                      type="button"
                      onClick={handleFlipCamera}
                      className="absolute top-3 right-3 px-2.5 py-1.5 rounded-xl bg-black/70 border border-white/15 text-[10px] font-bold uppercase tracking-wider text-white hover:bg-black/90 transition-all"
                    >
                      🔄 Flip
                    </button>

                    <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/70 border border-cyan-400/30 text-[10px] font-bold uppercase tracking-widest text-cyan-200 whitespace-nowrap">
                      Point at VibeCode, Venue, or Receipt QR
                    </div>
                  </div>
                </div>
              )}

              {/* Processing Spinner */}
              {scannerStatus === 'processing' && (
                <div className="py-10 bg-black/50 border border-blue-500/30 rounded-2xl flex flex-col items-center justify-center gap-3 text-center">
                  <div className="w-10 h-10 border-4 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                    Verifying BHNL Account &amp; Code…
                  </p>
                </div>
              )}

              {/* Camera Error State */}
              {scannerStatus === 'error' && (
                <div className="bg-red-950/30 border border-red-500/40 rounded-2xl p-4 text-center space-y-3">
                  <div className="text-3xl">📷</div>
                  <p className="text-xs text-red-200 leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => startCameraScanner(facingMode)}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold uppercase tracking-widest"
                  >
                    Try Camera Again
                  </button>
                </div>
              )}

              {/* Scan Result Card */}
              {scannerStatus === 'result' && scanResult && (
                <div
                  className={`rounded-2xl p-5 border text-center space-y-3 animate-fade-in ${
                    scanResult.ok
                      ? 'bg-emerald-950/30 border-emerald-500/50 shadow-[0_0_24px_rgba(16,185,129,0.2)]'
                      : 'bg-red-950/30 border-red-500/45'
                  }`}
                >
                  <div className="text-4xl">
                    {scanResult.ok ? (scanResult.kind === 'receipt' ? '🧾' : '✅') : '⚠️'}
                  </div>
                  <div>
                    <h3 className={`text-2xl font-['Bebas_Neue'] tracking-wider ${scanResult.ok ? 'text-emerald-300' : 'text-red-300'}`}>
                      {scanResult.title}
                    </h3>
                    {scanResult.subtitle && (
                      <p className="text-xs font-bold text-white mt-0.5">{scanResult.subtitle}</p>
                    )}
                  </div>

                  {scanResult.ok && scanResult.kind === 'receipt' && (
                    <div className="bg-black/60 border border-emerald-500/30 rounded-xl p-3.5 space-y-2 text-xs">
                      <div className="flex justify-between text-gray-300">
                        <span>Pre-Tax Bill Subtotal</span>
                        <span className="font-bold text-white">{scanResult.billTotal}</span>
                      </div>
                      <div className="flex justify-between text-gray-300">
                        <span>Receipt Bonus (4 L$ / $1)</span>
                        <span className="font-bold text-cyan-300">+{scanResult.billPoints} L$</span>
                      </div>
                      <div className="flex justify-between text-gray-300">
                        <span>Venue Visit Logged</span>
                        <span className="font-bold text-blue-300">+{scanResult.visitPoints} L$</span>
                      </div>
                      <div className="border-t border-white/10 pt-2 flex justify-between text-sm font-extrabold">
                        <span className="text-amber-300 uppercase tracking-wider">Total Deposited</span>
                        <span className="text-amber-300">+{scanResult.totalEarned} L$</span>
                      </div>
                      {scanResult.leveledUp && (
                        <div className="mt-1 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold uppercase tracking-wider text-[10px]">
                          ⭐ Level Up! You reached Lvl {scanResult.nextLevel}!
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-gray-300 leading-relaxed">{scanResult.message}</p>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => startCameraScanner(facingMode)}
                      className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold uppercase tracking-widest"
                    >
                      Scan Another
                    </button>
                    {scanResult.ok && scanResult.venueName && onViewEntity && (
                      <button
                        type="button"
                        onClick={() => {
                          const vn = scanResult.venueName
                          handleClose()
                          onViewEntity(vn)
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold uppercase tracking-widest"
                      >
                        View Venue
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Manual Receipt / Code Entry Fallback */}
              <form onSubmit={handleManualSubmit} className="bg-black/50 border border-white/10 rounded-2xl p-3.5 space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-400">
                  Manual Receipt or QR Code Entry
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualCode}
                    onChange={e => setManualCode(e.target.value)}
                    placeholder="e.g. BHNL-8F2K-9Q1M"
                    className="flex-1 px-3 py-2.5 rounded-xl bg-black border border-white/15 text-xs text-white placeholder-gray-500 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    disabled={!manualCode.trim() || scannerStatus === 'processing'}
                    className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-[10px] font-bold uppercase tracking-widest transition-colors"
                  >
                    Redeem
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
