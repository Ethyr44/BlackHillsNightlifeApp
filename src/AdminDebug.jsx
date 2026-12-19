import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from './supabaseClient'
import { ensureGoogleMapsLoaded } from './googleMapsLoader'
import { getDistanceInFeet } from './utils'
import { toast } from './GlobalToast'

const BLACK_HILLS_CENTER = { lat: 44.0805, lng: -103.2310 }

function isValidBlackHillsCoord(lat, lng) {
  const latNum = parseFloat(lat)
  const lngNum = parseFloat(lng)
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false
  if (latNum === 0 && lngNum === 0) return false
  return latNum >= 43.0 && latNum <= 45.0 && lngNum >= -104.5 && lngNum <= -102.2
}

async function resolveVenueCenterForRestore(maps, venueName, venueAddress) {
  const cleanName = String(venueName || '').trim()
  const cleanAddr = String(venueAddress || '').trim()
  if (!cleanName && !cleanAddr) return null
  const query = cleanAddr
    ? `${cleanName ? `${cleanName}, ` : ''}${cleanAddr}`
    : `${cleanName}, Black Hills, South Dakota`

  // 1) Try Places API (New)
  if (maps.places?.Place?.searchByText) {
    try {
      const { places } = await maps.places.Place.searchByText({
        textQuery: query,
        fields: ['displayName', 'formattedAddress', 'location'],
        locationBias: { center: BLACK_HILLS_CENTER, radius: 50000 },
        maxResultCount: 3,
      })
      const match = (places || []).find(p => {
        if (!p?.location) return false
        const la = typeof p.location.lat === 'function' ? p.location.lat() : p.location.lat
        const ln = typeof p.location.lng === 'function' ? p.location.lng() : p.location.lng
        return isValidBlackHillsCoord(la, ln)
      })
      if (match?.location) {
        const la = typeof match.location.lat === 'function' ? match.location.lat() : match.location.lat
        const ln = typeof match.location.lng === 'function' ? match.location.lng() : match.location.lng
        return { lat: Number(la.toFixed(6)), lng: Number(ln.toFixed(6)), source: 'Google Places POI' }
      }
    } catch {}
  }

  // 2) Try PlacesService
  if (maps.places?.PlacesService) {
    try {
      const service = new maps.places.PlacesService(document.createElement('div'))
      const found = await new Promise((resolve) => {
        service.findPlaceFromQuery(
          {
            query,
            fields: ['geometry', 'name'],
            locationBias: { center: BLACK_HILLS_CENTER, radius: 120000 },
          },
          (results, status) => {
            if (status === maps.places.PlacesServiceStatus.OK && results?.length) {
              const ok = results.find(r => r.geometry?.location && isValidBlackHillsCoord(r.geometry.location.lat(), r.geometry.location.lng()))
              resolve(ok || null)
            } else {
              resolve(null)
            }
          }
        )
      })
      if (found?.geometry?.location) {
        return {
          lat: Number(found.geometry.location.lat().toFixed(6)),
          lng: Number(found.geometry.location.lng().toFixed(6)),
          source: 'Google Places POI',
        }
      }
    } catch {}
  }

  // 3) Fallback to Google Geocoder (ROOFTOP priority)
  if (maps.Geocoder) {
    try {
      const geocoder = new maps.Geocoder()
      const bhBounds = new maps.LatLngBounds({ lat: 43.1, lng: -104.3 }, { lat: 44.9, lng: -102.3 })
      const geoAddr = cleanAddr
        ? (/(\bsd\b|south dakota|\bwy\b)/i.test(cleanAddr) ? cleanAddr : `${cleanAddr}, South Dakota`)
        : `${cleanName}, South Dakota`
      const results = await new Promise((resolve) => {
        geocoder.geocode({ address: geoAddr, bounds: bhBounds, region: 'US' }, (res, status) => {
          resolve(status === 'OK' && res?.length ? res : [])
        })
      })
      const valid = results.filter(r => r.geometry?.location && isValidBlackHillsCoord(r.geometry.location.lat(), r.geometry.location.lng()))
      const best = valid.find(r => r.geometry?.location_type === 'ROOFTOP') || valid[0]
      if (best?.geometry?.location) {
        return {
          lat: Number(best.geometry.location.lat().toFixed(6)),
          lng: Number(best.geometry.location.lng().toFixed(6)),
          source: best.geometry?.location_type || 'Geocoder',
        }
      }
    } catch {}
  }
  return null
}

function makePinIcon(maps, { kind, selected, dirty }) {
  const isVenue = kind === 'venue'
  const fill = isVenue ? (dirty ? '#f59e0b' : '#ec4899') : (dirty ? '#f59e0b' : '#22c55e')
  const halo = selected
    ? 'rgba(34,211,238,0.42)'
    : isVenue
      ? 'rgba(236,72,153,0.28)'
      : 'rgba(34,197,94,0.28)'
  const stroke = selected ? '#22d3ee' : '#ffffff'
  const glyph = isVenue ? 'V' : 'G'
  const size = selected ? 38 : 30

  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 36 36">` +
    `<circle cx="18" cy="18" r="16" fill="${halo}"/>` +
    `<circle cx="18" cy="18" r="11" fill="${fill}" stroke="${stroke}" stroke-width="${selected ? 3 : 2.2}"/>` +
    `<text x="18" y="22.5" text-anchor="middle" fill="#ffffff" font-family="Arial,sans-serif" font-size="13" font-weight="900">${glyph}</text>` +
    `</svg>`
  )

  return {
    url: `data:image/svg+xml;charset=UTF-8,${svg}`,
    scaledSize: new maps.Size(size, size),
    anchor: new maps.Point(size / 2, size / 2),
  }
}

export default function AdminDebug({ setTestOnboardingType, setShowSplash }) {
    const [loading, setLoading] = useState(false)

    // ── Drag-and-Drop Map Pin Editor States (Venues & GeoGifts) ──
    const [showMapEditor, setShowMapEditor] = useState(false)
    const [mapEditorLoading, setMapEditorLoading] = useState(false)
    const [mapEditorError, setMapEditorError] = useState('')
    const [mapType, setMapType] = useState('hybrid') // 'hybrid' | 'roadmap'
    const [showVenuesLayer, setShowVenuesLayer] = useState(true)
    const [showGiftsLayer, setShowGiftsLayer] = useState(true)
    const [autoSaveOnDrop, setAutoSaveOnDrop] = useState(true)

    const [venues, setVenues] = useState([])
    const [geoGifts, setGeoGifts] = useState([])
    const [originalCoordsMap, setOriginalCoordsMap] = useState({}) // key: "venue:<id>" | "gift:<id>" -> { lat, lng }
    const [dirtyPins, setDirtyPins] = useState({}) // key -> { kind, id, name, lat, lng }
    const [selectedPinKey, setSelectedPinKey] = useState('')
    const [savingPinKey, setSavingPinKey] = useState('')
    const [undoStack, setUndoStack] = useState([]) // [{ kind, id, name, prevLat, prevLng }]
    const [restoringVenues, setRestoringVenues] = useState(false)
    const [restoreReport, setRestoreReport] = useState(null)
    const [mapReady, setMapReady] = useState(false)

    const mapContainerRef = useRef(null)
    const mapObjRef = useRef(null)
    const markersMapRef = useRef(new Map()) // key -> google.maps.Marker
    const autoSaveRef = useRef(autoSaveOnDrop)
    useEffect(() => { autoSaveRef.current = autoSaveOnDrop }, [autoSaveOnDrop])

    const loadMapPins = useCallback(async () => {
        setMapEditorLoading(true)
        setMapEditorError('')
        try {
            const [{ data: vRows, error: vErr }, { data: gRows, error: gErr }] = await Promise.all([
                supabase.from('pages').select('id, name, address, lat, lng').eq('page_type', 'Venue').order('name', { ascending: true }),
                supabase.from('geo_gifts').select('id, title, lat, lng, reward_lp, expires_at').order('created_at', { ascending: false })
            ])
            if (vErr) throw vErr
            if (gErr) throw gErr

            const nextVenues = vRows || []
            const nextGifts = gRows || []
            const origMap = {}
            nextVenues.forEach(v => {
                if (v.lat != null && v.lng != null && !Number.isNaN(parseFloat(v.lat)) && !Number.isNaN(parseFloat(v.lng))) {
                    origMap[`venue:${v.id}`] = { lat: parseFloat(v.lat), lng: parseFloat(v.lng) }
                }
            })
            nextGifts.forEach(g => {
                if (g.lat != null && g.lng != null && !Number.isNaN(parseFloat(g.lat)) && !Number.isNaN(parseFloat(g.lng))) {
                    origMap[`gift:${g.id}`] = { lat: parseFloat(g.lat), lng: parseFloat(g.lng) }
                }
            })

            setVenues(nextVenues)
            setGeoGifts(nextGifts)
            setOriginalCoordsMap(origMap)
            setDirtyPins({})
            setUndoStack([])
        } catch (err) {
            setMapEditorError(err.message || 'Failed to load Venues & GeoGifts.')
        } finally {
            setMapEditorLoading(false)
        }
    }, [])

    const persistSinglePin = useCallback(async ({ kind, id, name, lat, lng }, { silent = false } = {}) => {
        const key = `${kind}:${id}`
        const table = kind === 'venue' ? 'pages' : 'geo_gifts'
        setSavingPinKey(key)
        const { data: updatedRows, error } = await supabase
            .from(table)
            .update({ lat, lng })
            .eq('id', id)
            .select('id, lat, lng')
        setSavingPinKey('')

        if (error) {
            toast.error(`Failed to save ${name}: ${error.message}`)
            return false
        }
        if (!updatedRows || updatedRows.length === 0) {
            toast.error(`Could not save "${name}" — update returned 0 rows (check RLS permissions).`)
            return false
        }

        setDirtyPins(prev => {
            const copy = { ...prev }
            delete copy[key]
            return copy
        })
        if (kind === 'venue') {
            window.dispatchEvent(new CustomEvent('bhnl-venues-updated'))
        }
        if (!silent) {
            toast.success(`📍 Saved ${kind === 'venue' ? 'Venue' : 'GeoGift'} "${name}" (${lat.toFixed(6)}, ${lng.toFixed(6)})`)
        }
        return true
    }, [])

    const applyLocalPinCoords = useCallback((kind, id, name, nextLat, nextLng, { recordUndo = true, skipAutoSave = false } = {}) => {
        const key = `${kind}:${id}`
        const latFixed = Number(Number(nextLat).toFixed(6))
        const lngFixed = Number(Number(nextLng).toFixed(6))
        if (!Number.isFinite(latFixed) || !Number.isFinite(lngFixed)) return

        if (kind === 'venue') {
            setVenues(prev => prev.map(v => {
                if (v.id !== id) return v
                if (recordUndo && v.lat != null && v.lng != null) {
                    setUndoStack(s => [...s.slice(-19), { kind, id, name, prevLat: parseFloat(v.lat), prevLng: parseFloat(v.lng) }])
                }
                return { ...v, lat: latFixed, lng: lngFixed }
            }))
        } else {
            setGeoGifts(prev => prev.map(g => {
                if (g.id !== id) return g
                if (recordUndo && g.lat != null && g.lng != null) {
                    setUndoStack(s => [...s.slice(-19), { kind, id, name, prevLat: parseFloat(g.lat), prevLng: parseFloat(g.lng) }])
                }
                return { ...g, lat: latFixed, lng: lngFixed }
            }))
        }

        setSelectedPinKey(key)

        if (autoSaveRef.current && !skipAutoSave) {
            persistSinglePin({ kind, id, name, lat: latFixed, lng: lngFixed })
        } else {
            setDirtyPins(prev => ({ ...prev, [key]: { kind, id, name, lat: latFixed, lng: lngFixed } }))
        }
    }, [persistSinglePin])

    // Initialize Google Map when editor opens
    useEffect(() => {
        if (!showMapEditor) {
            markersMapRef.current.forEach(m => m.setMap(null))
            markersMapRef.current.clear()
            mapObjRef.current = null
            setMapReady(false)
            return
        }

        loadMapPins()
        let cancelled = false

        ensureGoogleMapsLoaded()
            .then((maps) => {
                if (cancelled || !mapContainerRef.current) return
                if (!mapObjRef.current) {
                    mapObjRef.current = new maps.Map(mapContainerRef.current, {
                        center: BLACK_HILLS_CENTER,
                        zoom: 13,
                        mapTypeId: mapType,
                        tilt: 0,
                        streetViewControl: false,
                        fullscreenControl: true,
                        mapTypeControl: false,
                        gestureHandling: 'greedy',
                    })
                }
                setMapReady(true)
            })
            .catch((err) => {
                if (!cancelled) setMapEditorError(err.message || 'Could not initialize Google Maps.')
            })

        return () => { cancelled = true }
    }, [showMapEditor, loadMapPins])

    // Sync Map Type (Satellite Hybrid vs Street)
    useEffect(() => {
        if (mapObjRef.current) {
            mapObjRef.current.setMapTypeId(mapType)
        }
    }, [mapType])

    // Sync Draggable Venue & GeoGift Markers
    useEffect(() => {
        if (!showMapEditor || !mapObjRef.current || !window.google?.maps?.Marker) return
        const maps = window.google.maps
        const map = mapObjRef.current
        const activeKeys = new Set()

        const upsertMarker = ({ kind, id, name, lat, lng }) => {
            const latNum = parseFloat(lat)
            const lngNum = parseFloat(lng)
            if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return

            const key = `${kind}:${id}`
            activeKeys.add(key)
            const isSelected = selectedPinKey === key
            const isDirty = Boolean(dirtyPins[key])
            const icon = makePinIcon(maps, { kind, selected: isSelected, dirty: isDirty })

            const existing = markersMapRef.current.get(key)
            if (existing) {
                const currPos = existing.getPosition()
                if (!currPos || Math.abs(currPos.lat() - latNum) > 1e-7 || Math.abs(currPos.lng() - lngNum) > 1e-7) {
                    existing.setPosition({ lat: latNum, lng: lngNum })
                }
                existing.setIcon(icon)
                existing.setZIndex(isSelected ? 500 : kind === 'venue' ? 200 : 300)
                if (existing.getMap() !== map) existing.setMap(map)
                return
            }

            const marker = new maps.Marker({
                map,
                position: { lat: latNum, lng: lngNum },
                draggable: true,
                title: `${kind === 'venue' ? 'Venue' : 'GeoGift'}: ${name} (Drag to reposition)`,
                icon,
                zIndex: isSelected ? 500 : kind === 'venue' ? 200 : 300,
            })

            marker.addListener('click', () => {
                setSelectedPinKey(key)
            })

            marker.addListener('dragstart', () => {
                setSelectedPinKey(key)
            })

            marker.addListener('dragend', (ev) => {
                if (!ev?.latLng) return
                applyLocalPinCoords(kind, id, name, ev.latLng.lat(), ev.latLng.lng())
            })

            markersMapRef.current.set(key, marker)
        }

        if (showVenuesLayer) {
            venues.forEach(v => upsertMarker({ kind: 'venue', id: v.id, name: v.name, lat: v.lat, lng: v.lng }))
        }
        if (showGiftsLayer) {
            geoGifts.forEach(g => upsertMarker({ kind: 'gift', id: g.id, name: g.title || 'GeoGift', lat: g.lat, lng: g.lng }))
        }

        // Remove hidden or deleted markers cleanly
        markersMapRef.current.forEach((marker, key) => {
            if (!activeKeys.has(key)) {
                maps.event.clearInstanceListeners(marker)
                marker.setMap(null)
                markersMapRef.current.delete(key)
            }
        })
    }, [showMapEditor, mapReady, venues, geoGifts, showVenuesLayer, showGiftsLayer, selectedPinKey, dirtyPins, applyLocalPinCoords])

    const handleJumpToPin = (key) => {
        setSelectedPinKey(key)
        if (!key || !mapObjRef.current) return
        const [kind, idStr] = key.split(':')
        const item = kind === 'venue'
            ? venues.find(v => String(v.id) === idStr)
            : geoGifts.find(g => String(g.id) === idStr)
        if (!item) return
        const latNum = parseFloat(item.lat)
        const lngNum = parseFloat(item.lng)
        if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
            mapObjRef.current.panTo({ lat: latNum, lng: lngNum })
            mapObjRef.current.setZoom(19)
        }
    }

    const handleDropSelectedAtCenter = () => {
        if (!selectedPinKey || !mapObjRef.current) return
        const center = mapObjRef.current.getCenter()
        if (!center) return
        const [kind, idStr] = selectedPinKey.split(':')
        const item = kind === 'venue'
            ? venues.find(v => String(v.id) === idStr)
            : geoGifts.find(g => String(g.id) === idStr)
        if (!item) return
        applyLocalPinCoords(kind, item.id, item.name || item.title || 'Pin', center.lat(), center.lng())
    }

    const handleUndoLastMove = async () => {
        if (undoStack.length === 0) return
        const last = undoStack[undoStack.length - 1]
        setUndoStack(prev => prev.slice(0, -1))
        applyLocalPinCoords(last.kind, last.id, last.name, last.prevLat, last.prevLng, { recordUndo: false })
        if (mapObjRef.current) {
            mapObjRef.current.panTo({ lat: last.prevLat, lng: last.prevLng })
        }
    }

    const handleSaveAllDirtyPins = async () => {
        const list = Object.values(dirtyPins)
        if (list.length === 0) return
        let saved = 0
        for (const item of list) {
            const ok = await persistSinglePin(item, { silent: true })
            if (ok) saved += 1
        }
        toast.success(`✅ Saved ${saved} of ${list.length} repositioned map pins!`)
    }

    const handleResetPinToOriginal = (pin) => {
        const orig = originalCoordsMap[`${pin.kind}:${pin.id}`]
        if (!orig) return
        applyLocalPinCoords(pin.kind, pin.id, pin.name, orig.lat, orig.lng)
        if (mapObjRef.current) {
            mapObjRef.current.panTo({ lat: orig.lat, lng: orig.lng })
        }
    }

    // Audits ALL existing Venue pages against visible map markers, restores missing/out-of-bounds pins via Google Places/Geocoder,
    // rebuilds all canvas markers cleanly, flags any overlapping markers (< 8ft), and syncs the main Map viewport.
    const handleRestoreAllVenueMarkers = async () => {
        setRestoringVenues(true)
        setRestoreReport(null)
        setShowMapEditor(true)
        setShowVenuesLayer(true)

        try {
            const maps = await ensureGoogleMapsLoaded()
            const { data: allVenueRows, error } = await supabase
                .from('pages')
                .select('id, name, address, lat, lng, page_type')
                .eq('page_type', 'Venue')
                .order('name', { ascending: true })

            if (error) throw error
            const rows = allVenueRows || []

            const restored = []
            const unresolved = []
            const finalVenues = []

            for (const v of rows) {
                if (isValidBlackHillsCoord(v.lat, v.lng)) {
                    finalVenues.push({ ...v, lat: parseFloat(v.lat), lng: parseFloat(v.lng) })
                    continue
                }

                // Missing or out-of-region coordinates -> restore via Google Places POI / Geocoder
                const resolved = await resolveVenueCenterForRestore(maps, v.name, v.address)
                if (resolved && isValidBlackHillsCoord(resolved.lat, resolved.lng)) {
                    const { data: savedRows, error: upErr } = await supabase
                        .from('pages')
                        .update({ lat: resolved.lat, lng: resolved.lng })
                        .eq('id', v.id)
                        .select('id')

                    if (!upErr && savedRows && savedRows.length > 0) {
                        restored.push({ id: v.id, name: v.name, lat: resolved.lat, lng: resolved.lng, source: resolved.source })
                        finalVenues.push({ ...v, lat: resolved.lat, lng: resolved.lng })
                    } else {
                        unresolved.push({ id: v.id, name: v.name, reason: upErr?.message || 'Blocked by RLS' })
                        finalVenues.push(v)
                    }
                } else {
                    unresolved.push({ id: v.id, name: v.name, reason: v.address ? 'No Black Hills match found' : 'No address set' })
                    finalVenues.push(v)
                }

                await new Promise(r => setTimeout(r, 180))
            }

            // Detect any distinct venues stacked within 8 feet of each other
            const validList = finalVenues.filter(v => isValidBlackHillsCoord(v.lat, v.lng))
            const closePairs = []
            for (let i = 0; i < validList.length; i++) {
                for (let j = i + 1; j < validList.length; j++) {
                    const d = getDistanceInFeet(validList[i].lat, validList[i].lng, validList[j].lat, validList[j].lng)
                    if (d <= 8) {
                        closePairs.push({
                            a: validList[i],
                            b: validList[j],
                            feet: Math.round(d),
                        })
                    }
                }
            }

            // Clear and force-rebuild every marker on the Debug map canvas so 100% of valid venues are visible
            markersMapRef.current.forEach((marker) => {
                try {
                    maps.event.clearInstanceListeners(marker)
                    marker.setMap(null)
                } catch {}
            })
            markersMapRef.current.clear()

            const origMap = {}
            validList.forEach(v => {
                origMap[`venue:${v.id}`] = { lat: parseFloat(v.lat), lng: parseFloat(v.lng) }
            })
            setOriginalCoordsMap(prev => ({ ...prev, ...origMap }))
            setVenues(finalVenues)
            setDirtyPins({})

            // Notify main Map.jsx to immediately reload fresh venue pins
            window.dispatchEvent(new CustomEvent('bhnl-venues-updated'))

            const report = {
                totalDbVenues: rows.length,
                visibleValidMarkers: validList.length,
                restored,
                unresolved,
                closePairs,
                checkedAt: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
            }
            setRestoreReport(report)

            if (restored.length > 0) {
                toast.success(`✅ Restored ${restored.length} venue markers! ${validList.length}/${rows.length} venues active on Map.`)
            } else if (unresolved.length > 0) {
                toast.error(`⚠️ ${unresolved.length} venues still need manual coordinates.`)
            } else {
                toast.success(`✅ All ${validList.length}/${rows.length} venue markers verified & synced to Map!`)
            }
        } catch (err) {
            toast.error('Restore Venue Markers failed: ' + (err.message || err))
        } finally {
            setRestoringVenues(false)
        }
    }

    const selectedPinInfo = (() => {
        if (!selectedPinKey) return null
        const [kind, idStr] = selectedPinKey.split(':')
        if (kind === 'venue') {
            const v = venues.find(x => String(x.id) === idStr)
            if (!v) return null
            return { kind: 'venue', id: v.id, name: v.name, subtitle: v.address || 'Venue', lat: v.lat, lng: v.lng }
        }
        const g = geoGifts.find(x => String(x.id) === idStr)
        if (!g) return null
        return { kind: 'gift', id: g.id, name: g.title || 'GeoGift', subtitle: `+${g.reward_lp || 0} L$ Cache`, lat: g.lat, lng: g.lng }
    })()

    const selectedShiftFeet = (() => {
        if (!selectedPinInfo) return null
        const orig = originalCoordsMap[`${selectedPinInfo.kind}:${selectedPinInfo.id}`]
        const latNum = parseFloat(selectedPinInfo.lat)
        const lngNum = parseFloat(selectedPinInfo.lng)
        if (!orig || !Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null
        return Math.round(getDistanceInFeet(orig.lat, orig.lng, latNum, lngNum))
    })()

    const dirtyCount = Object.keys(dirtyPins).length

    // 1. Trigger Splashscreen
    const handleRunSplash = () => {
        if (setShowSplash) {
            setShowSplash('welcome')
        } else {
            alert("Splash screen state not connected.")
        }
    }

    // 2. Global Notifications
    const handleTestNotifications = async () => {
        if (!window.confirm("Send a test notification to EVERY user in the database?")) return
        setLoading(true)
        const { error } = await supabase.rpc('test_global_notification')
        if (error) alert("Error: " + error.message)
        else alert("Notifications broadcasted!")
        setLoading(false)
    }

    // 3. Global Daily Bonus
    const handleTestBonus = async () => {
        if (!window.confirm("Distribute 50 L$ to EVERY user in the database?")) return
        setLoading(true)
        const { error } = await supabase.rpc('test_global_daily_bonus')
        if (error) alert("Error: " + error.message)
        else alert("50 L$ distributed to all users!")
        setLoading(false)
    }

    // 4. Test Account Creation (Ghost Auth)
    const handleTestAccount = async () => {
        if (!window.confirm("Warning: Creating a dummy account via client auth may switch your active browser session. Proceed?")) return
        setLoading(true)
        const dummyEmail = `debug_${Date.now()}@example.com`
        const dummyPassword = 'DebugPassword123!'

        const { data: authData, error: authError } = await supabase.auth.signUp({
            email: dummyEmail,
            password: dummyPassword
        })

        if (authError || !authData?.user?.id) {
            alert("Creation failed: " + (authError?.message || 'No user returned from auth'))
        } else {
            await supabase.from('profiles').update({
                username: `DebugUser_${Math.floor(Math.random() * 1000)}`,
                account_type: 'Regular',
                account_status: 'approved',
                onboarding_complete: true
            }).eq('id', authData.user.id)

            alert(`Test account created: ${dummyEmail}`)
        }
        setLoading(false)
    }

    // 5. Clear All Notifications
    const handleClearNotifications = async () => {
        if (!window.confirm("WARNING: This will delete EVERY notification for ALL users. Proceed?")) return
        setLoading(true)
        const { error } = await supabase.from('notifications').delete().not('id', 'is', null)
        if (error) alert("Error: " + error.message)
        else alert("All notifications have been wiped!")
        setLoading(false)
    }

    // 6. Reset and Close All KSocial Sessions
    const handleResetKSocialSessions = async () => {
        if (!window.confirm("WARNING: This will shut down and reset ALL live KSocial sessions, clear all singer queues, and return the KSocial page to its default state. Proceed?")) return
        setLoading(true)
        try {
            const { error: singersErr } = await supabase.from('session_singers').delete().not('id', 'is', null)
            if (singersErr) throw singersErr

            const { error: sessionsErr } = await supabase.from('active_sessions').delete().not('id', 'is', null)
            if (sessionsErr) throw sessionsErr

            const { error: tourneyErr } = await supabase.from('active_tournaments').update({ status: 'completed' }).eq('status', 'active')
            if (tourneyErr) console.warn('Tournament reset warning:', tourneyErr)

            const { error: evErr } = await supabase.from('events').delete().ilike('description', '🎤 LIVE NOW! The Stage is open at%')
            if (evErr) console.warn('Event cleanup warning:', evErr)

            localStorage.removeItem('bhnl_joined_session')
            localStorage.removeItem('bhnl_host_mode')

            alert("All KSocial sessions have been shut down and reset to default!")
        } catch (err) {
            alert("Error resetting KSocial sessions: " + err.message)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="space-y-6 animate-fade-in pb-10">
            <h3 className="text-3xl font-['Bebas_Neue'] text-red-500 tracking-widest border-b border-red-900/50 pb-2">God Mode (Debug)</h3>

            {/* 🗺️ Interactive Drag-and-Drop Map Pin Customizer (Venues & GeoGifts) */}
            <div className="bg-gradient-to-br from-cyan-950/35 via-[#0a1122] to-purple-950/25 border border-cyan-500/35 p-5 sm:p-6 rounded-3xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h4 className="text-cyan-300 text-sm font-extrabold uppercase tracking-widest flex items-center gap-2">
                            <span>🗺️</span>
                            <span>Drag-and-Drop Map Pin Customizer</span>
                        </h4>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                            Drag any Venue (<span className="text-pink-400 font-bold">V</span>) or GeoGift (<span className="text-emerald-400 font-bold">G</span>) pin on satellite view to customize exact map coordinates.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleRestoreAllVenueMarkers}
                            disabled={restoringVenues}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-extrabold uppercase tracking-widest shadow-[0_0_16px_rgba(16,185,129,0.3)] transition-all"
                        >
                            {restoringVenues ? 'Restoring Markers...' : '🔄 Restore All Venue Markers'}
                        </button>
                        {showMapEditor && (
                            <button
                                type="button"
                                onClick={loadMapPins}
                                disabled={mapEditorLoading}
                                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-[10px] font-bold uppercase tracking-widest transition-colors"
                            >
                                {mapEditorLoading ? 'Syncing...' : '🔄 Reload Pins'}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setShowMapEditor(prev => !prev)}
                            className={`px-4 py-2 rounded-xl text-[10px] font-extrabold uppercase tracking-widest transition-all ${
                                showMapEditor
                                    ? 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                                    : 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-[0_0_18px_rgba(34,211,238,0.3)]'
                            }`}
                        >
                            {showMapEditor ? 'Hide Map Editor' : '📍 Open Drag-and-Drop Map'}
                        </button>
                    </div>
                </div>

                {/* Venue Marker Audit & Restore Report */}
                {restoreReport && (
                    <div className="bg-black/60 border border-emerald-500/35 rounded-2xl p-4 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold uppercase tracking-widest text-emerald-300 text-[11px]">
                                ✅ Venue Marker Integrity Check ({restoreReport.checkedAt})
                            </span>
                            <button
                                type="button"
                                onClick={() => setRestoreReport(null)}
                                className="text-[10px] font-bold uppercase tracking-wider text-gray-400 hover:text-white"
                            >
                                Dismiss ✕
                            </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="bg-white/[0.04] border border-white/10 rounded-xl p-2.5">
                                <span className="text-[9px] uppercase tracking-widest text-gray-400 block">Venues in DB</span>
                                <span className="text-lg font-extrabold text-white">{restoreReport.totalDbVenues}</span>
                            </div>
                            <div className="bg-emerald-950/35 border border-emerald-500/30 rounded-xl p-2.5">
                                <span className="text-[9px] uppercase tracking-widest text-emerald-300 block">Visible Markers</span>
                                <span className="text-lg font-extrabold text-emerald-300">
                                    {restoreReport.visibleValidMarkers} / {restoreReport.totalDbVenues}
                                </span>
                            </div>
                            <div className="bg-cyan-950/35 border border-cyan-500/30 rounded-xl p-2.5">
                                <span className="text-[9px] uppercase tracking-widest text-cyan-300 block">Auto-Restored</span>
                                <span className="text-lg font-extrabold text-cyan-300">{restoreReport.restored.length}</span>
                            </div>
                            <div className="bg-amber-950/35 border border-amber-500/30 rounded-xl p-2.5">
                                <span className="text-[9px] uppercase tracking-widest text-amber-300 block">Needs Attention</span>
                                <span className="text-lg font-extrabold text-amber-300">{restoreReport.unresolved.length}</span>
                            </div>
                        </div>

                        {restoreReport.restored.length > 0 && (
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-300">Restored Coordinates:</p>
                                <div className="flex flex-wrap gap-1.5">
                                    {restoreReport.restored.map(r => (
                                        <button
                                            key={r.id}
                                            type="button"
                                            onClick={() => handleJumpToPin(`venue:${r.id}`)}
                                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-[10px] font-bold hover:bg-cyan-500/25"
                                        >
                                            📍 {r.name} ({r.source})
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {restoreReport.unresolved.length > 0 && (
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">Unresolved (Select to Drop Manually):</p>
                                <div className="flex flex-wrap gap-1.5">
                                    {restoreReport.unresolved.map(u => (
                                        <button
                                            key={u.id}
                                            type="button"
                                            onClick={() => setSelectedPinKey(`venue:${u.id}`)}
                                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-bold hover:bg-amber-500/25"
                                        >
                                            ⚠️ {u.name} — {u.reason}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {restoreReport.closePairs.length > 0 && (
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-purple-300">
                                    Overlapping / Same-Building Pins (&le; 8 ft apart):
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {restoreReport.closePairs.map((pair, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => handleJumpToPin(`venue:${pair.a.id}`)}
                                            className="px-2.5 py-1 rounded-lg bg-purple-500/15 border border-purple-400/35 text-purple-200 text-[10px] font-bold hover:bg-purple-500/25"
                                        >
                                            🔎 {pair.a.name} &amp; {pair.b.name} ({pair.feet} ft)
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {showMapEditor && (
                    <div className="space-y-3 pt-1">
                        {/* Controls Toolbar */}
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setShowVenuesLayer(v => !v)}
                                className={`px-3 py-1.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border transition-all ${
                                    showVenuesLayer
                                        ? 'bg-pink-600/25 text-pink-200 border-pink-400/50'
                                        : 'bg-black/40 text-gray-500 border-gray-800'
                                }`}
                            >
                                📍 Venues ({venues.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowGiftsLayer(g => !g)}
                                className={`px-3 py-1.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest border transition-all ${
                                    showGiftsLayer
                                        ? 'bg-emerald-600/25 text-emerald-200 border-emerald-400/50'
                                        : 'bg-black/40 text-gray-500 border-gray-800'
                                }`}
                            >
                                🎁 GeoGifts ({geoGifts.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setMapType(t => (t === 'hybrid' ? 'roadmap' : 'hybrid'))}
                                className="px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest bg-white/10 hover:bg-white/15 text-white border border-white/15"
                            >
                                {mapType === 'hybrid' ? '🗺️ Street' : '🛰️ Satellite'}
                            </button>

                            <label className="ml-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/50 border border-white/10 cursor-pointer text-[10px] font-bold uppercase tracking-wider text-gray-200">
                                <input
                                    type="checkbox"
                                    checked={autoSaveOnDrop}
                                    onChange={e => setAutoSaveOnDrop(e.target.checked)}
                                    className="accent-cyan-400"
                                />
                                <span>⚡ Auto-Save on Drop</span>
                            </label>
                        </div>

                        {/* Quick Jump Selector + Batch / Undo Bar */}
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={selectedPinKey}
                                onChange={e => handleJumpToPin(e.target.value)}
                                className="flex-1 min-w-[220px] bg-black border border-white/15 focus:border-cyan-400 text-white text-xs rounded-xl px-3 py-2.5 outline-none"
                            >
                                <option value="">🎯 Jump to a Venue or GeoGift pin...</option>
                                <optgroup label={`📍 Venues (${venues.length})`}>
                                    {venues.map(v => {
                                        const hasCoords = v.lat != null && v.lng != null && !Number.isNaN(parseFloat(v.lat))
                                        return (
                                            <option key={`venue:${v.id}`} value={`venue:${v.id}`}>
                                                {v.name}{hasCoords ? '' : ' (⚠️ No Pin Set)'}
                                            </option>
                                        )
                                    })}
                                </optgroup>
                                <optgroup label={`🎁 Active GeoGifts (${geoGifts.length})`}>
                                    {geoGifts.map(g => (
                                        <option key={`gift:${g.id}`} value={`gift:${g.id}`}>
                                            {g.title || `GeoGift #${g.id}`} (+{g.reward_lp || 0} L$)
                                        </option>
                                    ))}
                                </optgroup>
                            </select>

                            {undoStack.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleUndoLastMove}
                                    className="px-3 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-amber-200 text-[10px] font-extrabold uppercase tracking-widest"
                                >
                                    ↩️ Undo ({undoStack.length})
                                </button>
                            )}

                            {!autoSaveOnDrop && dirtyCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleSaveAllDirtyPins}
                                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold uppercase tracking-widest shadow-lg"
                                >
                                    💾 Save All ({dirtyCount})
                                </button>
                            )}
                        </div>

                        {mapEditorError && (
                            <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/40 text-xs text-red-300">
                                {mapEditorError}
                            </div>
                        )}

                        {/* Interactive Drag-and-Drop Map Canvas */}
                        <div data-no-page-swipe="true" className="relative rounded-2xl overflow-hidden border-2 border-cyan-500/35 bg-[#060a14]">
                            <div ref={mapContainerRef} className="w-full h-[420px] sm:h-[460px]" />
                            {mapEditorLoading && (
                                <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex items-center justify-center pointer-events-none">
                                    <span className="text-xs font-bold uppercase tracking-widest text-cyan-300 animate-pulse">
                                        Loading Venues &amp; GeoGifts...
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Selected Pin Inspector */}
                        {selectedPinInfo ? (
                            <div className="bg-black/65 border border-white/12 rounded-2xl p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className={`text-[9px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                                                selectedPinInfo.kind === 'venue'
                                                    ? 'bg-pink-500/20 text-pink-200 border-pink-400/40'
                                                    : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                                            }`}>
                                                {selectedPinInfo.kind === 'venue' ? '📍 Venue' : '🎁 GeoGift'}
                                            </span>
                                            <span className="text-sm font-bold text-white truncate">{selectedPinInfo.name}</span>
                                            {selectedShiftFeet !== null && selectedShiftFeet > 0 && (
                                                <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                                                    Moved {selectedShiftFeet.toLocaleString()} ft
                                                </span>
                                            )}
                                            {dirtyPins[selectedPinKey] && (
                                                <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-500/25 text-orange-200 border border-orange-400/45">
                                                    Unsaved
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-gray-400 mt-0.5 truncate">{selectedPinInfo.subtitle}</p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {(!selectedPinInfo.lat || !selectedPinInfo.lng) ? (
                                            <button
                                                type="button"
                                                onClick={handleDropSelectedAtCenter}
                                                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-extrabold uppercase tracking-wider"
                                            >
                                                📍 Place at Map Center
                                            </button>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (mapObjRef.current) {
                                                            mapObjRef.current.panTo({ lat: parseFloat(selectedPinInfo.lat), lng: parseFloat(selectedPinInfo.lng) })
                                                            mapObjRef.current.setZoom(20)
                                                        }
                                                    }}
                                                    className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold uppercase tracking-wider"
                                                >
                                                    🔍 20x Roof
                                                </button>
                                                {originalCoordsMap[selectedPinKey] && selectedShiftFeet > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleResetPinToOriginal(selectedPinInfo)}
                                                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-amber-500/25 text-amber-200 text-[10px] font-bold uppercase tracking-wider"
                                                    >
                                                        ↩️ Reset
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={savingPinKey === selectedPinKey}
                                                    onClick={() => persistSinglePin({
                                                        kind: selectedPinInfo.kind,
                                                        id: selectedPinInfo.id,
                                                        name: selectedPinInfo.name,
                                                        lat: parseFloat(selectedPinInfo.lat),
                                                        lng: parseFloat(selectedPinInfo.lng),
                                                    })}
                                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-extrabold uppercase tracking-wider"
                                                >
                                                    {savingPinKey === selectedPinKey ? 'Saving...' : '💾 Save Pin'}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {selectedPinInfo.lat != null && selectedPinInfo.lng != null && (
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div>
                                            <label className="text-[9px] font-bold uppercase tracking-widest text-gray-500 block mb-1">Latitude</label>
                                            <input
                                                type="number"
                                                step="0.000001"
                                                value={selectedPinInfo.lat}
                                                onChange={e => applyLocalPinCoords(selectedPinInfo.kind, selectedPinInfo.id, selectedPinInfo.name, e.target.value, selectedPinInfo.lng, { recordUndo: false, skipAutoSave: true })}
                                                className="w-full bg-black border border-white/15 focus:border-cyan-400 text-cyan-200 font-mono text-xs rounded-lg px-2.5 py-1.5 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] font-bold uppercase tracking-widest text-gray-500 block mb-1">Longitude</label>
                                            <input
                                                type="number"
                                                step="0.000001"
                                                value={selectedPinInfo.lng}
                                                onChange={e => applyLocalPinCoords(selectedPinInfo.kind, selectedPinInfo.id, selectedPinInfo.name, selectedPinInfo.lat, e.target.value, { recordUndo: false, skipAutoSave: true })}
                                                className="w-full bg-black border border-white/15 focus:border-cyan-400 text-cyan-200 font-mono text-xs rounded-lg px-2.5 py-1.5 outline-none"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <p className="text-[11px] text-gray-400 text-center py-1">
                                Drag any <span className="text-pink-400 font-bold">V</span> (Venue) or <span className="text-emerald-400 font-bold">G</span> (GeoGift) pin directly on the map, or tap a pin to inspect its coordinates.
                            </p>
                        )}
                    </div>
                )}
            </div>

            {/* 🚀 Test Onboarding Flows */}
            <div className="bg-gray-900 border border-gray-800 p-6 rounded-3xl">
                <h4 className="text-white text-sm font-bold uppercase tracking-widest mb-4">🚀 Test Onboarding Flows</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {['Regular', 'Singer', 'Venue', 'Performer', 'Host'].map(role => (
                        <button
                            key={role}
                            onClick={() => setTestOnboardingType(role)}
                            className="bg-black hover:bg-gray-800 text-purple-400 hover:text-white border border-gray-800 hover:border-purple-500/50 py-3 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-colors"
                        >
                            {role} Flow
                        </button>
                    ))}
                </div>
                <p className="text-[9px] text-gray-500 uppercase tracking-widest mt-3">Triggers the specialized onboarding UI for the selected account type.</p>
            </div>

            {/* 🌍 Global Actions */}
            <div className="bg-red-900/10 border border-red-500/30 p-6 rounded-3xl">
                <h4 className="text-red-400 text-sm font-bold uppercase tracking-widest mb-4">🌍 Global Triggers</h4>
                <div className="space-y-3">
                    <button onClick={handleTestNotifications} disabled={loading} className="w-full bg-red-900/30 text-red-500 hover:bg-red-600 hover:text-white border border-red-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors">
                        🔔 Blast Test Notification to All
                    </button>
                    <button onClick={handleTestBonus} disabled={loading} className="w-full bg-yellow-900/30 text-yellow-500 hover:bg-yellow-600 hover:text-black border border-yellow-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors">
                        💰 Trigger Daily Bonus (All Users)
                    </button>
                    <button onClick={handleClearNotifications} disabled={loading} className="w-full bg-red-950/40 text-red-400 hover:bg-red-600 hover:text-white border border-red-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors shadow-[0_0_15px_rgba(239,68,68,0.15)]">
                        🗑️ Clear ALL Notifications
                    </button>
                    <button onClick={handleResetKSocialSessions} disabled={loading} className="w-full bg-purple-950/40 text-purple-400 hover:bg-purple-600 hover:text-white border border-purple-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors shadow-[0_0_15px_rgba(168,85,247,0.15)]">
                        🎤 Reset and Close all KSocial Sessions
                    </button>
                    <button onClick={handleRestoreAllVenueMarkers} disabled={loading || restoringVenues} className="w-full bg-emerald-950/40 text-emerald-300 hover:bg-emerald-600 hover:text-white border border-emerald-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors shadow-[0_0_15px_rgba(16,185,129,0.15)]">
                        {restoringVenues ? '🔄 Checking & Restoring Venue Markers...' : '📍 Restore All Venue Markers'}
                    </button>
                </div>
            </div>

            {/* ⚙️ Local Tests */}
            <div className="bg-blue-900/10 border border-blue-500/30 p-6 rounded-3xl">
                <h4 className="text-blue-400 text-sm font-bold uppercase tracking-widest mb-4">⚙️ Local Tests</h4>
                <div className="space-y-3">
                    <button onClick={handleRunSplash} className="w-full bg-black text-blue-400 hover:text-white border border-blue-500/50 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors">
                        🎬 Run Splashscreen
                    </button>
                    <button onClick={handleTestAccount} disabled={loading} className="w-full bg-black text-gray-400 hover:text-white border border-gray-700 py-4 rounded-xl text-xs font-bold uppercase tracking-widest transition-colors">
                        👤 Generate Dummy Account
                    </button>
                </div>
            </div>

        </div>
    )
}
