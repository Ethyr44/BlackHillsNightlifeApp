import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import { uploadMediaToBucket, getDistanceInFeet } from './utils'

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Black Hills regional center (Rapid City area) used to bias Places/Geocoding queries
const BLACK_HILLS_CENTER = { lat: 44.0805, lng: -103.2310 };
const MAX_BH_RADIUS_FEET = 150 * 5280; // 150-mile guard so ambiguous names never resolve out-of-region

const generateDefaultWeek = () => {
  let week = {};
  DAYS_OF_WEEK.forEach(day => {
    // Defaulting to 4 PM - 2 AM since it's nightlife
    week[day] = { isOpen: true, open: '16:00', close: '02:00' };
  });
  return week;
};

let googleMapsLoaderPromise = null;

function ensureGoogleMapsLoaded() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser environment required'));

  const loadLibraries = async () => {
    if (window.google?.maps?.importLibrary) {
      await Promise.all([
        window.google.maps.importLibrary('maps'),
        window.google.maps.importLibrary('places').catch(() => {}),
        window.google.maps.importLibrary('geocoding').catch(() => {}),
        window.google.maps.importLibrary('marker').catch(() => {}),
      ]);
    }
    if (!window.google?.maps?.Map) {
      throw new Error('Google Maps API failed to initialize.');
    }
    return window.google.maps;
  };

  if (window.google?.maps?.Map || window.google?.maps?.importLibrary) {
    return loadLibraries();
  }

  if (googleMapsLoaderPromise) return googleMapsLoaderPromise;

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      googleMapsLoaderPromise = null;
      return reject(new Error('Missing VITE_GOOGLE_MAPS_API_KEY in environment.'));
    }

    const existing = document.getElementById('google-maps-script');
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'google-maps-script';
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,marker&map_ids=e48372c619f58e7f83289663&v=weekly&loading=async`;
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        googleMapsLoaderPromise = null;
        reject(new Error('Could not load Google Maps JS API script.'));
      };
      document.head.appendChild(script);
    }

    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (window.google?.maps?.Map || window.google?.maps?.importLibrary) {
        clearInterval(timer);
        loadLibraries().then(resolve).catch(err => {
          googleMapsLoaderPromise = null;
          reject(err);
        });
      } else if (Date.now() - startedAt > 12000) {
        clearInterval(timer);
        googleMapsLoaderPromise = null;
        reject(new Error('Timed out waiting for Google Maps JS API.'));
      }
    }, 120);
  });

  return googleMapsLoaderPromise;
}

const isWithinBlackHillsRegion = (lat, lng) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return getDistanceInFeet(BLACK_HILLS_CENTER.lat, BLACK_HILLS_CENTER.lng, lat, lng) <= MAX_BH_RADIUS_FEET;
};

/**
 * Resolves the exact building center point for a Venue using:
 * 1) Google Places Business POI (building center coordinates of the actual establishment)
 * 2) Google Geocoder prioritizing ROOFTOP parcel precision
 */
async function resolveBuildingCenterPoint(venueName, venueAddress) {
  const maps = await ensureGoogleMapsLoaded();
  const cleanName = String(venueName || '').trim();
  const cleanAddr = String(venueAddress || '').trim();
  if (!cleanName && !cleanAddr) {
    return { ok: false, error: 'Enter a Venue Name or Physical Address first.' };
  }

  const query = cleanAddr
    ? `${cleanName ? `${cleanName}, ` : ''}${cleanAddr}`
    : `${cleanName}, Black Hills, South Dakota`;

  // 1A) Try modern Places API (New) Place.searchByText if available
  if (maps.places?.Place?.searchByText) {
    try {
      const { places } = await maps.places.Place.searchByText({
        textQuery: query,
        fields: ['displayName', 'formattedAddress', 'location'],
        locationBias: {
          center: BLACK_HILLS_CENTER,
          radius: 50000, // 50 km max for Place.searchByText circle bias
        },
        maxResultCount: 3,
      });
      const match = (places || []).find(p => {
        if (!p?.location) return false;
        const lat = typeof p.location.lat === 'function' ? p.location.lat() : p.location.lat;
        const lng = typeof p.location.lng === 'function' ? p.location.lng() : p.location.lng;
        return isWithinBlackHillsRegion(lat, lng);
      });
      if (match?.location) {
        const lat = Number((typeof match.location.lat === 'function' ? match.location.lat() : match.location.lat).toFixed(6));
        const lng = Number((typeof match.location.lng === 'function' ? match.location.lng() : match.location.lng).toFixed(6));
        return {
          ok: true,
          lat,
          lng,
          precision: 'GOOGLE PLACE POI',
          matchedName: match.displayName || cleanName,
          matchedAddress: match.formattedAddress || cleanAddr,
        };
      }
    } catch {
      // Fall through gracefully to legacy PlacesService / Geocoder
    }
  }

  // 1B) Try PlacesService.findPlaceFromQuery (standard Maps JS Places library)
  if (maps.places?.PlacesService) {
    try {
      const dummyDiv = document.createElement('div');
      const service = new maps.places.PlacesService(dummyDiv);
      const placeResult = await new Promise((resolve) => {
        service.findPlaceFromQuery(
          {
            query,
            fields: ['geometry', 'name', 'formatted_address', 'place_id'],
            locationBias: {
              center: BLACK_HILLS_CENTER,
              radius: 120000,
            },
          },
          (results, status) => {
            if (status === maps.places.PlacesServiceStatus.OK && results?.length) {
              const inRegion = results.find(r => {
                const loc = r.geometry?.location;
                return loc && isWithinBlackHillsRegion(loc.lat(), loc.lng());
              });
              resolve(inRegion || null);
            } else {
              resolve(null);
            }
          }
        );
      });

      if (placeResult?.geometry?.location) {
        const lat = Number(placeResult.geometry.location.lat().toFixed(6));
        const lng = Number(placeResult.geometry.location.lng().toFixed(6));
        return {
          ok: true,
          lat,
          lng,
          precision: 'GOOGLE PLACE POI',
          matchedName: placeResult.name || cleanName,
          matchedAddress: placeResult.formatted_address || cleanAddr,
        };
      }
    } catch {
      // Fall through to Geocoder
    }
  }

  // 2) Fallback to Google Geocoder prioritizing ROOFTOP precision
  if (maps.Geocoder) {
    try {
      const geocoder = new maps.Geocoder();
      const bhBounds = new maps.LatLngBounds(
        { lat: 43.1, lng: -104.2 },
        { lat: 44.9, lng: -102.3 }
      );
      const geocodeAddress = cleanAddr
        ? (cleanAddr.toLowerCase().includes('sd') || cleanAddr.toLowerCase().includes('south dakota') || cleanAddr.toLowerCase().includes('wy')
            ? cleanAddr
            : `${cleanAddr}, South Dakota`)
        : `${cleanName}, South Dakota`;

      const results = await new Promise((resolve) => {
        geocoder.geocode({ address: geocodeAddress, bounds: bhBounds, region: 'US' }, (res, status) => {
          if (status === 'OK' && res?.length) resolve(res);
          else resolve([]);
        });
      });

      const regional = results.filter(r => {
        const loc = r.geometry?.location;
        return loc && isWithinBlackHillsRegion(loc.lat(), loc.lng());
      });
      const best =
        regional.find(r => r.geometry?.location_type === 'ROOFTOP') ||
        regional[0] ||
        null;

      if (best?.geometry?.location) {
        const lat = Number(best.geometry.location.lat().toFixed(6));
        const lng = Number(best.geometry.location.lng().toFixed(6));
        return {
          ok: true,
          lat,
          lng,
          precision: best.geometry?.location_type || 'GEOCODED',
          matchedName: cleanName,
          matchedAddress: best.formatted_address || cleanAddr,
        };
      }
    } catch {
      // Fall through to error
    }
  }

  return { ok: false, error: 'Could not find a Black Hills building coordinate for this venue.' };
}

const getPrecisionBadgeStyle = (precision) => {
  const p = String(precision || '').toUpperCase();
  if (p === 'GOOGLE PLACE POI' || p === 'ROOFTOP' || p === 'MANUAL ROOFTOP') {
    return 'bg-emerald-950/60 text-emerald-300 border-emerald-500/45';
  }
  if (p === 'SAVED PIN' || p === 'RANGE_INTERPOLATED' || p === 'GEOMETRIC_CENTER') {
    return 'bg-cyan-950/60 text-cyan-300 border-cyan-500/40';
  }
  if (p === 'NOT FOUND' || p === 'APPROXIMATE') {
    return 'bg-amber-950/60 text-amber-300 border-amber-500/40';
  }
  return 'bg-gray-800 text-gray-400 border-gray-700';
};

export default function AdminPages() {
  const [pages, setPages] = useState([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)

  const [pageName, setPageName] = useState('')
  const [pageType, setPageType] = useState('Venue')
  const [editingPageId, setEditingPageId] = useState(null)
  const [profilePic, setProfilePic] = useState('')
  const [slideshowUrls, setSlideshowUrls] = useState([])
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const [facebook, setFacebook] = useState('')
  const [cost, setCost] = useState('$$')

  // GPS Building Center-Point States
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [pinPrecision, setPinPrecision] = useState('')
  const [pinMatchInfo, setPinMatchInfo] = useState('')
  const [locatingPin, setLocatingPin] = useState(false)
  const [showMiniMap, setShowMiniMap] = useState(false)
  const [miniMapType, setMiniMapType] = useState('hybrid') // 'hybrid' | 'roadmap'
  const [miniMapError, setMiniMapError] = useState('')

  const miniMapContainerRef = useRef(null)
  const miniMapObjRef = useRef(null)
  const miniMarkerObjRef = useRef(null)

  // Batch Refine All Venues Modal States
  const [showBatchModal, setShowBatchModal] = useState(false)
  const [batchScanning, setBatchScanning] = useState(false)
  const [batchApplying, setBatchApplying] = useState(false)
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0, label: '' })
  const [batchResults, setBatchResults] = useState([])

  const [availableTags, setAvailableTags] = useState([])
  const [selectedTags, setSelectedTags] = useState([])

  // Ownership States
  const [venueUsers, setVenueUsers] = useState([])
  const [ownerId, setOwnerId] = useState('')

  const [menuUrl, setMenuUrl] = useState('')
  const [popularSongs, setPopularSongs] = useState(['', '', ''])
  const [hoursOfOp, setHoursOfOp] = useState(generateDefaultWeek())
  const [happyHour, setHappyHour] = useState(generateDefaultWeek())

  useEffect(() => { fetchPages() }, [])

  const fetchPages = async () => {
    const { data: pData } = await supabase.from('pages').select('*').order('created_at', { ascending: false })
    if (pData) setPages(pData)

    const { data: catData } = await supabase.from('system_categories').select('name').eq('category_type', 'venue')
    if (catData) setAvailableTags(catData.map(c => c.name))

    const { data: vUsers } = await supabase.from('profiles').select('id, username').eq('account_type', 'Venue').eq('account_status', 'approved')
    if (vUsers) setVenueUsers(vUsers)
  }

  // Initialize / synchronize Satellite Mini-Map when open
  useEffect(() => {
    if (!showMiniMap || pageType !== 'Venue') {
      if (miniMarkerObjRef.current) {
        if (typeof miniMarkerObjRef.current.setMap === 'function') miniMarkerObjRef.current.setMap(null)
        else miniMarkerObjRef.current.map = null
        miniMarkerObjRef.current = null
      }
      miniMapObjRef.current = null
      return
    }

    let cancelled = false
    const parsedLat = parseFloat(lat)
    const parsedLng = parseFloat(lng)
    const center = Number.isFinite(parsedLat) && Number.isFinite(parsedLng)
      ? { lat: parsedLat, lng: parsedLng }
      : BLACK_HILLS_CENTER
    const initialZoom = Number.isFinite(parsedLat) && Number.isFinite(parsedLng) ? 19 : 12

    ensureGoogleMapsLoaded()
      .then((maps) => {
        if (cancelled || !miniMapContainerRef.current) return
        setMiniMapError('')

        if (!miniMapObjRef.current) {
          const map = new maps.Map(miniMapContainerRef.current, {
            center,
            zoom: initialZoom,
            mapTypeId: miniMapType,
            tilt: 0,
            streetViewControl: false,
            fullscreenControl: false,
            mapTypeControl: false,
            gestureHandling: 'greedy',
          })

          // High-contrast crosshair SVG icon anchored at exact center (18, 18)
          const crosshairSvg = encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">` +
            `<circle cx="18" cy="18" r="14" fill="rgba(255,45,120,0.22)" stroke="#ffffff" stroke-width="2"/>` +
            `<circle cx="18" cy="18" r="4.5" fill="#ff2d78" stroke="#ffffff" stroke-width="2"/>` +
            `<line x1="18" y1="2" x2="18" y2="10" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>` +
            `<line x1="18" y1="26" x2="18" y2="34" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>` +
            `<line x1="2" y1="18" x2="10" y2="18" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>` +
            `<line x1="26" y1="18" x2="34" y2="18" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>` +
            `</svg>`
          )

          const marker = new maps.Marker({
            map,
            position: center,
            draggable: true,
            title: 'Drag or tap roof to set exact building center point',
            icon: {
              url: `data:image/svg+xml;charset=UTF-8,${crosshairSvg}`,
              scaledSize: new maps.Size(36, 36),
              anchor: new maps.Point(18, 18),
            },
          })

          const applyPickedCoords = (latLng) => {
            const nextLat = Number(latLng.lat().toFixed(6))
            const nextLng = Number(latLng.lng().toFixed(6))
            setLat(String(nextLat))
            setLng(String(nextLng))
            setPinPrecision('MANUAL ROOFTOP')
            setPinMatchInfo('Manually positioned on satellite roof center')
          }

          marker.addListener('dragend', (ev) => {
            if (ev?.latLng) applyPickedCoords(ev.latLng)
          })

          map.addListener('click', (ev) => {
            if (ev?.latLng) {
              marker.setPosition(ev.latLng)
              applyPickedCoords(ev.latLng)
            }
          })

          miniMapObjRef.current = map
          miniMarkerObjRef.current = marker
        } else {
          miniMapObjRef.current.setMapTypeId(miniMapType)
          if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
            const pos = { lat: parsedLat, lng: parsedLng }
            miniMarkerObjRef.current?.setPosition(pos)
            miniMapObjRef.current.panTo(pos)
            if ((miniMapObjRef.current.getZoom() || 0) < 18) {
              miniMapObjRef.current.setZoom(19)
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setMiniMapError(err.message || 'Could not load Satellite Mini-Map.')
      })

    return () => { cancelled = true }
  }, [showMiniMap, pageType, miniMapType, lat, lng])

  const handleAutoLocateVenue = async () => {
    if (!pageName.trim() && !address.trim()) {
      return alert('Enter a Business Name or Physical Address first.')
    }
    setLocatingPin(true)
    setMiniMapError('')
    try {
      const res = await resolveBuildingCenterPoint(pageName, address)
      if (!res.ok) {
        alert(res.error || 'Could not locate building center point.')
      } else {
        setLat(String(res.lat))
        setLng(String(res.lng))
        setPinPrecision(res.precision)
        setPinMatchInfo(res.matchedAddress || res.matchedName || '')
        setShowMiniMap(true)
        if (miniMapObjRef.current) {
          const pos = { lat: res.lat, lng: res.lng }
          miniMapObjRef.current.setCenter(pos)
          miniMapObjRef.current.setZoom(19)
          miniMarkerObjRef.current?.setPosition(pos)
        }
      }
    } catch (err) {
      alert(err.message || 'Google Maps lookup failed.')
    }
    setLocatingPin(false)
  }

  const handleRunBatchScan = async () => {
    const venuePages = pages.filter(p => p.page_type === 'Venue')
    if (venuePages.length === 0) return alert('No Venue pages found.')

    setBatchScanning(true)
    setBatchResults([])
    setBatchProgress({ current: 0, total: venuePages.length, label: 'Initializing Google Maps Places & Geocoder...' })

    try {
      await ensureGoogleMapsLoaded()
    } catch (err) {
      alert(err.message || 'Could not initialize Google Maps API.')
      setBatchScanning(false)
      return
    }

    const scanned = []
    for (let i = 0; i < venuePages.length; i++) {
      const v = venuePages[i]
      setBatchProgress({ current: i + 1, total: venuePages.length, label: v.name })
      const res = await resolveBuildingCenterPoint(v.name, v.address)

      const oldLat = v.lat != null && !Number.isNaN(parseFloat(v.lat)) ? parseFloat(v.lat) : null
      const oldLng = v.lng != null && !Number.isNaN(parseFloat(v.lng)) ? parseFloat(v.lng) : null

      if (res.ok) {
        const shiftFeet = oldLat !== null && oldLng !== null
          ? Math.round(getDistanceInFeet(oldLat, oldLng, res.lat, res.lng))
          : null
        const isHighPrecision = res.precision === 'GOOGLE PLACE POI' || res.precision === 'ROOFTOP'
        const autoSelect = isHighPrecision && (shiftFeet === null || shiftFeet >= 12)
        scanned.push({
          id: v.id,
          name: v.name,
          address: v.address || '',
          oldLat,
          oldLng,
          newLat: res.lat,
          newLng: res.lng,
          precision: res.precision,
          matchedName: res.matchedName,
          matchedAddress: res.matchedAddress,
          shiftFeet,
          found: true,
          selected: autoSelect,
        })
      } else {
        scanned.push({
          id: v.id,
          name: v.name,
          address: v.address || '',
          oldLat,
          oldLng,
          newLat: null,
          newLng: null,
          precision: 'NOT FOUND',
          matchedName: '',
          matchedAddress: res.error || '',
          shiftFeet: null,
          found: false,
          selected: false,
        })
      }

      setBatchResults([...scanned])
      // Gentle pacing so Google Maps Places/Geocoder never hits QPS throttling
      if (i < venuePages.length - 1) {
        await new Promise(r => setTimeout(r, 240))
      }
    }

    setBatchScanning(false)
  }

  const handleApplyBatchRefinements = async () => {
    const toApply = batchResults.filter(r => r.selected && r.found && Number.isFinite(r.newLat) && Number.isFinite(r.newLng))
    if (toApply.length === 0) return alert('Select at least one venue refinement to apply.')

    setBatchApplying(true)
    let successCount = 0
    const errors = []

    for (const item of toApply) {
      const { error } = await supabase
        .from('pages')
        .update({ lat: item.newLat, lng: item.newLng })
        .eq('id', item.id)

      if (error) {
        errors.push(`${item.name}: ${error.message}`)
      } else {
        successCount += 1
      }
    }

    await fetchPages()
    setBatchApplying(false)

    if (errors.length > 0) {
      alert(`Updated ${successCount} of ${toApply.length} venues.\nErrors:\n${errors.slice(0, 5).join('\n')}`)
    } else {
      alert(`✅ Updated ${successCount} venue building center points in Supabase!`)
      setShowBatchModal(false)
    }
  }

  const handleFileUpload = async (event, isSlideshow = false) => {
    const rawFile = event.target.files[0]
    if (!rawFile) return
    setUploading(true)

    try {
      const res = await uploadMediaToBucket(supabase, 'avatars', rawFile, 'pages/page')
      if (isSlideshow) {
          setSlideshowUrls(prev => [...prev, res.publicUrl])
      } else {
          setProfilePic(res.publicUrl)
      }
    } catch (err) {
      alert(err.message || 'Error processing image!')
    }
    setUploading(false)
  }

  const toggleTag = (tag) => {
      setSelectedTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag])
  }

  const resetForm = () => {
    setPageName(''); setPageType('Venue'); setEditingPageId(null); setProfilePic(''); setSlideshowUrls([]);
    setAddress(''); setPhone(''); setWebsite(''); setFacebook(''); setCost('$$'); setSelectedTags([]); setOwnerId('');
    setLat(''); setLng(''); setPinPrecision(''); setPinMatchInfo(''); setShowMiniMap(false); setMiniMapError('');
    setMenuUrl(''); setPopularSongs(['', '', '']); setHoursOfOp(generateDefaultWeek()); setHappyHour(generateDefaultWeek());
  }

  const savePage = async () => {
    if (!pageName) return alert('Name is required')
    setLoading(true)

    const parsedLat = lat !== '' && lat !== null ? parseFloat(lat) : null
    const parsedLng = lng !== '' && lng !== null ? parseFloat(lng) : null

    const payload = {
      name: pageName,
      page_type: pageType,
      profile_pic: profilePic && !profilePic.includes('dicebear') ? profilePic : null,
      slideshow_urls: slideshowUrls,
      address, phone, website, facebook, cost,
      tags: selectedTags,
      owner_id: ownerId || null,
      lat: Number.isFinite(parsedLat) ? parsedLat : null,
      lng: Number.isFinite(parsedLng) ? parsedLng : null,
      menu_url: menuUrl,
      popular_songs: popularSongs.filter(song => song.trim() !== ''),
      hours_of_operation: hoursOfOp,
      happy_hour_schedule: happyHour
    }

    if (editingPageId) {
      const { error } = await supabase.from('pages').update(payload).eq('id', editingPageId)
      if (error) {
        alert(`Operation Failed: ${error.message}`)
        setLoading(false)
        return
      }
    } else {
      const { error } = await supabase.from('pages').insert([payload])
      if (error) {
        alert(`Operation Failed: ${error.message}`)
        setLoading(false)
        return
      }
    }

    resetForm()
    fetchPages()
    setLoading(false)
  }

  const editPage = (p) => {
    setEditingPageId(p.id)
    setPageName(p.name)
    setPageType(p.page_type)
    setProfilePic(p.profile_pic || '')
    setSlideshowUrls(p.slideshow_urls || [])
    setAddress(p.address || '')
    setPhone(p.phone || '')
    setWebsite(p.website || '')
    setFacebook(p.facebook || '')
    setCost(p.cost || '$$')
    setSelectedTags(p.tags || [])
    setOwnerId(p.owner_id || '')
    const hasCoords = p.lat != null && p.lng != null && !Number.isNaN(parseFloat(p.lat)) && !Number.isNaN(parseFloat(p.lng))
    setLat(hasCoords ? String(p.lat) : '')
    setLng(hasCoords ? String(p.lng) : '')
    setPinPrecision(hasCoords ? 'SAVED PIN' : '')
    setPinMatchInfo('')
    setShowMiniMap(p.page_type === 'Venue' && hasCoords)
    setMenuUrl(p.menu_url || '')
    setPopularSongs(p.popular_songs?.length ? [...p.popular_songs, '', '', ''].slice(0, 3) : ['', '', ''])
    setHoursOfOp(p.hours_of_operation && Object.keys(p.hours_of_operation).length > 0 ? p.hours_of_operation : generateDefaultWeek())
    setHappyHour(p.happy_hour_schedule && Object.keys(p.happy_hour_schedule).length > 0 ? p.happy_hour_schedule : generateDefaultWeek())
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const deletePage = async (id) => {
    if (!window.confirm("Delete this page?")) return
    const { error } = await supabase.from('pages').delete().eq('id', id)
    if (error) {
        alert(`Operation Failed: ${error.message}`)
        return
    }
    fetchPages()
  }

  const renderScheduleBuilder = (title, schedule, setSchedule) => (
      <div className="bg-black/50 border border-gray-800 p-4 rounded-xl">
          <label className="text-[10px] font-bold uppercase tracking-widest text-cyan-400 mb-3 block">{title}</label>
          <div className="space-y-2">
              {DAYS_OF_WEEK.map(day => (
                  <div key={day} className="flex items-center justify-between gap-2 bg-gray-900/50 p-2 rounded-lg border border-gray-800">
                      <div className="w-16">
                          <span className="text-[10px] text-white font-bold uppercase tracking-widest">{day.slice(0,3)}</span>
                      </div>
                      <div className="flex items-center gap-2 flex-1 justify-end">
                          <button
                              type="button"
                              onClick={() => setSchedule(prev => ({ ...prev, [day]: { ...prev[day], isOpen: !prev[day].isOpen } }))}
                              className={`px-3 py-1 rounded text-[9px] font-bold uppercase tracking-widest transition-colors ${schedule[day]?.isOpen ? 'bg-green-900/30 text-green-400 border border-green-500/30' : 'bg-red-900/30 text-red-400 border border-red-500/30'}`}
                          >
                              {schedule[day]?.isOpen ? 'Open' : 'Closed'}
                          </button>

                          {schedule[day]?.isOpen ? (
                              <div className="flex items-center gap-1">
                                  <input
                                      type="time"
                                      value={schedule[day].open}
                                      onChange={e => setSchedule(prev => ({ ...prev, [day]: { ...prev[day], open: e.target.value } }))}
                                      className="bg-black border border-gray-700 text-white text-xs rounded p-1 outline-none focus:border-blue-500"
                                  />
                                  <span className="text-gray-500 text-xs">-</span>
                                  <input
                                      type="time"
                                      value={schedule[day].close}
                                      onChange={e => setSchedule(prev => ({ ...prev, [day]: { ...prev[day], close: e.target.value } }))}
                                      className="bg-black border border-gray-700 text-white text-xs rounded p-1 outline-none focus:border-blue-500"
                                  />
                              </div>
                          ) : (
                              <div className="text-[10px] text-gray-600 font-bold uppercase tracking-widest px-8">-- : --</div>
                          )}
                      </div>
                  </div>
              ))}
          </div>
      </div>
  )

  const venueCount = pages.filter(p => p.page_type === 'Venue').length
  const selectedBatchCount = batchResults.filter(r => r.selected && r.found).length

  const batchModalNode = showBatchModal ? (
    <div
      onClick={() => { if (!batchScanning && !batchApplying) setShowBatchModal(false) }}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-5 animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] bg-[#090d1c] border-2 border-cyan-500/40 rounded-3xl overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.9)] flex flex-col"
      >
        <div className="p-5 border-b border-white/10 bg-black/50 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-2xl sm:text-3xl font-['Bebas_Neue'] text-cyan-400 tracking-wider leading-none">
              🛰️ Batch Refine Venue Building Center Points
            </h3>
            <p className="text-[11px] text-gray-400 mt-1">
              Queries Google Places POIs &amp; Rooftop Geocoding to snap venue pins dead-center on each building roof.
            </p>
          </div>
          <button
            type="button"
            disabled={batchScanning || batchApplying}
            onClick={() => setShowBatchModal(false)}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-gray-300 hover:text-white flex items-center justify-center flex-shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="p-4 sm:p-5 border-b border-white/10 bg-black/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchScanning || batchApplying}
              onClick={handleRunBatchScan}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 text-white text-xs font-extrabold uppercase tracking-widest shadow-lg transition-all"
            >
              {batchScanning
                ? `Scanning ${batchProgress.current}/${batchProgress.total}...`
                : batchResults.length > 0
                  ? '🔄 Re-Scan All Venues'
                  : `🚀 Scan All ${venueCount} Venues`}
            </button>

            {batchResults.length > 0 && !batchScanning && (
              <>
                <button
                  type="button"
                  onClick={() => setBatchResults(prev => prev.map(r => ({
                    ...r,
                    selected: r.found && (r.precision === 'GOOGLE PLACE POI' || r.precision === 'ROOFTOP')
                  })))}
                  className="px-3 py-2 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/40 text-[10px] font-bold uppercase tracking-widest"
                >
                  Select High-Precision
                </button>
                <button
                  type="button"
                  onClick={() => setBatchResults(prev => prev.map(r => ({ ...r, selected: false })))}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 text-[10px] font-bold uppercase tracking-widest"
                >
                  Clear All
                </button>
              </>
            )}
          </div>

          {batchScanning && (
            <span className="text-xs text-cyan-300 font-semibold truncate max-w-xs">
              Locating: {batchProgress.label}
            </span>
          )}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5">
          {batchResults.length === 0 && !batchScanning ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-white/10 rounded-2xl bg-black/30">
              <p className="text-3xl">🛰️</p>
              <p className="text-sm font-bold text-white">Ready to scan {venueCount} Black Hills venues</p>
              <p className="text-xs text-gray-400 max-w-md mx-auto">
                Click &ldquo;Scan All Venues&rdquo; to preview exact Google Places building center-point coordinates and distance shifts in feet before applying anything to Supabase.
              </p>
            </div>
          ) : (
            batchResults.map((item) => (
              <label
                key={item.id}
                className={`flex items-start gap-3 p-3.5 rounded-2xl border transition-all ${
                  item.found
                    ? item.selected
                      ? 'bg-emerald-950/25 border-emerald-500/45 cursor-pointer'
                      : 'bg-black/45 border-white/10 hover:border-white/20 cursor-pointer'
                    : 'bg-red-950/15 border-red-500/25 opacity-70'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!item.found || batchScanning || batchApplying}
                  checked={item.selected}
                  onChange={() => setBatchResults(prev => prev.map(r => r.id === item.id ? { ...r, selected: !r.selected } : r))}
                  className="mt-1 w-4 h-4 accent-emerald-500 flex-shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white truncate">{item.name}</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getPrecisionBadgeStyle(item.precision)}`}>
                        {item.precision}
                      </span>
                      {item.found && (
                        <span className={`text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          item.shiftFeet === null
                            ? 'bg-purple-500/20 text-purple-200 border-purple-400/40'
                            : item.shiftFeet >= 25
                              ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                              : 'bg-white/10 text-gray-300 border-white/15'
                        }`}>
                          {item.shiftFeet === null ? 'New Pin' : `Shift: ${item.shiftFeet.toLocaleString()} ft`}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.found ? (
                    <div className="text-[11px] text-gray-400 space-y-0.5">
                      <p className="truncate">
                        Match: <span className="text-gray-200">{item.matchedName}</span>
                        {item.matchedAddress ? ` — ${item.matchedAddress}` : ''}
                      </p>
                      <p className="font-mono text-[10px] text-gray-500">
                        {item.oldLat !== null ? `${item.oldLat.toFixed(6)}, ${item.oldLng.toFixed(6)}` : 'No current pin'}
                        {' → '}
                        <span className="text-cyan-300">{item.newLat.toFixed(6)}, {item.newLng.toFixed(6)}</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-red-300/80">{item.matchedAddress || 'No match found in Black Hills region.'}</p>
                  )}
                </div>
              </label>
            ))
          )}
        </div>

        <div className="p-4 border-t border-white/10 bg-black/60 flex items-center justify-between gap-3">
          <span className="text-xs text-gray-400 font-semibold">
            {selectedBatchCount} venue{selectedBatchCount === 1 ? '' : 's'} selected
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={batchScanning || batchApplying}
              onClick={() => setShowBatchModal(false)}
              className="px-4 py-2.5 rounded-xl border border-white/15 text-gray-300 hover:bg-white/10 disabled:opacity-40 text-xs font-bold uppercase tracking-widest"
            >
              Close
            </button>
            <button
              type="button"
              disabled={batchScanning || batchApplying || selectedBatchCount === 0}
              onClick={handleApplyBatchRefinements}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-extrabold uppercase tracking-widest shadow-lg"
            >
              {batchApplying ? 'Applying...' : `✅ Apply ${selectedBatchCount} Center Points`}
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top GIS Batch Refine Bar */}
      <div className="bg-gradient-to-r from-cyan-950/50 via-[#0d1526] to-blue-950/50 border border-cyan-500/30 p-4 rounded-xl flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-extrabold text-cyan-300 uppercase tracking-widest flex items-center gap-2">
            <span>🛰️</span>
            <span>Venue GIS Building Center-Point Precision</span>
          </h4>
          <p className="text-xs text-gray-400 mt-0.5">
            Snap all {venueCount} venues to exact Google Places building center points or inspect roofs individually below.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBatchModal(true)}
          className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-extrabold uppercase tracking-widest shadow-[0_0_18px_rgba(34,211,238,0.3)] transition-all"
        >
          🛰️ Batch Refine All Venues
        </button>
      </div>

      <div className="bg-gray-900 border border-gray-800 p-6 rounded-xl">
        <h3 className="text-2xl font-['Bebas_Neue'] text-blue-400 tracking-widest mb-4">{editingPageId ? 'Edit Page' : 'Create Page'}</h3>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
              <input type="text" value={pageName} onChange={e => setPageName(e.target.value)} placeholder="Business Name" className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500" />
              <select value={pageType} onChange={e => setPageType(e.target.value)} className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500">
                  <option value="Venue">Venue / Hotspot</option>
                  <option value="Performer">Performer / Artist</option>
                  <option value="Business">Local Business</option>
              </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <input type="text" value={address} onChange={e => setAddress(e.target.value)} placeholder="Physical Address" className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500" />
              <input type="text" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone Number" className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500" />
          </div>

          {/* Building Center-Point Locator (Google Places POI + Interactive Satellite Mini-Map) */}
          {pageType === 'Venue' && (
              <div className="bg-black/50 border border-cyan-500/30 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                          <label className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-400">
                              📍 GPS Building Center-Point Locator
                          </label>
                          {pinPrecision && (
                              <span className={`text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getPrecisionBadgeStyle(pinPrecision)}`}>
                                  {pinPrecision}
                              </span>
                          )}
                      </div>
                      <div className="flex items-center gap-2">
                          <button
                              type="button"
                              disabled={locatingPin}
                              onClick={handleAutoLocateVenue}
                              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[10px] font-extrabold uppercase tracking-widest transition-colors"
                          >
                              {locatingPin ? 'Locating...' : '🔍 Auto-Locate Center Point'}
                          </button>
                          <button
                              type="button"
                              onClick={() => setShowMiniMap(v => !v)}
                              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 text-[10px] font-bold uppercase tracking-widest transition-colors"
                          >
                              {showMiniMap ? 'Hide Satellite' : '🛰️ Satellite Pin'}
                          </button>
                      </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                      <div>
                          <label className="text-[9px] font-bold uppercase tracking-widest text-gray-500 block mb-1">Latitude</label>
                          <input
                              type="number"
                              step="0.000001"
                              value={lat}
                              onChange={e => { setLat(e.target.value); setPinPrecision('MANUAL'); }}
                              placeholder="44.080512"
                              className="w-full bg-black border border-gray-700 text-white text-xs font-mono rounded-lg p-2.5 outline-none focus:border-cyan-500"
                          />
                      </div>
                      <div>
                          <label className="text-[9px] font-bold uppercase tracking-widest text-gray-500 block mb-1">Longitude</label>
                          <input
                              type="number"
                              step="0.000001"
                              value={lng}
                              onChange={e => { setLng(e.target.value); setPinPrecision('MANUAL'); }}
                              placeholder="-103.231045"
                              className="w-full bg-black border border-gray-700 text-white text-xs font-mono rounded-lg p-2.5 outline-none focus:border-cyan-500"
                          />
                      </div>
                  </div>

                  {pinMatchInfo && (
                      <p className="text-[11px] text-emerald-300/90">
                          ✓ {pinMatchInfo}
                      </p>
                  )}

                  {showMiniMap && (
                      <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-gray-400">
                                  Tap or drag the crosshair onto the exact center of the building roof.
                              </span>
                              <button
                                  type="button"
                                  onClick={() => setMiniMapType(t => (t === 'hybrid' ? 'roadmap' : 'hybrid'))}
                                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold uppercase tracking-wider flex-shrink-0"
                              >
                                  {miniMapType === 'hybrid' ? '🗺️ Street' : '🛰️ Satellite'}
                              </button>
                          </div>
                          {miniMapError ? (
                              <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/35 text-xs text-red-300">
                                  {miniMapError}
                              </div>
                          ) : (
                              <div
                                  ref={miniMapContainerRef}
                                  className="w-full h-64 rounded-xl overflow-hidden border border-cyan-500/35 bg-[#070b14]"
                              />
                          )}
                      </div>
                  )}
              </div>
          )}

          {/* Venue Owner Assignment UI */}
          {pageType === 'Venue' && (
              <div className="mb-4 pt-4 border-t border-gray-800">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-cyan-400 mb-2 block">Link to Venue Account (Optional)</label>
                  <select
                      value={ownerId}
                      onChange={e => setOwnerId(e.target.value)}
                      className="w-full bg-black border border-cyan-900/50 p-4 rounded-xl text-white outline-none focus:border-cyan-500"
                  >
                      <option value="">-- No Owner Assigned --</option>
                      {venueUsers.map(vu => (
                          <option key={vu.id} value={vu.id}>{vu.username}</option>
                      ))}
                  </select>
                  <p className="text-[9px] text-gray-500 mt-1 uppercase tracking-widest font-bold">Linking an account allows the Map pin to open their managed Venue Dashboard.</p>
              </div>
          )}

          <div className="pt-4 border-t border-gray-800">
              <label className="text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-2 block">Primary Logo/Avatar</label>
              <div className="flex gap-4 items-center">
                  {profilePic && <img src={profilePic} className="w-16 h-16 rounded-lg object-cover border border-gray-700" alt="Preview" />}
                  <input type="file" accept="image/*,image/gif,.gif" onChange={(e) => handleFileUpload(e, false)} disabled={uploading} className="text-xs text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-gray-800 file:text-white hover:file:bg-gray-700" />
              </div>
          </div>

          <div className="pt-4 border-t border-gray-800">
              <label className="text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-2 block">Atmosphere &amp; Tags</label>
              <div className="flex flex-wrap gap-2">
                  {availableTags.map(tag => (
                      <button type="button" key={tag} onClick={() => toggleTag(tag)} className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all ${selectedTags.includes(tag) ? 'bg-blue-600 text-white shadow-[0_0_10px_rgba(37,99,235,0.5)]' : 'bg-black text-gray-500 border border-gray-800 hover:border-gray-600'}`}>
                          {tag}
                      </button>
                  ))}
              </div>
          </div>

          {/* MENU & SONGS */}
          {pageType === 'Venue' && (
              <div className="pt-4 border-t border-gray-800 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                          <label className="text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-2 block">Menu / Specials URL</label>
                          <input type="text" value={menuUrl} onChange={e => setMenuUrl(e.target.value)} placeholder="https://..." className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500" />
                      </div>
                      <div>
                          <label className="text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-2 block">Top 3 Karaoke Songs</label>
                          <div className="flex gap-2">
                              {popularSongs.map((song, i) => (
                                  <input key={i} type="text" value={song} onChange={e => { const newSongs = [...popularSongs]; newSongs[i] = e.target.value; setPopularSongs(newSongs); }} placeholder={`#${i + 1}`} className="w-full bg-black border border-gray-700 text-white rounded-lg p-3 outline-none focus:border-blue-500 text-xs" />
                              ))}
                          </div>
                      </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {renderScheduleBuilder("Standard Operating Hours", hoursOfOp, setHoursOfOp)}
                      {renderScheduleBuilder("Happy Hour Specials", happyHour, setHappyHour)}
                  </div>
              </div>
          )}

          <button type="button" onClick={savePage} disabled={loading || uploading} className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-gray-800 text-white font-bold py-4 rounded-xl uppercase tracking-widest text-xs transition-colors shadow-lg">
            {loading ? 'Saving...' : editingPageId ? 'Update Page' : 'Create Page'}
          </button>
          {editingPageId && <button type="button" onClick={resetForm} className="w-full mt-2 bg-transparent border border-gray-700 hover:bg-gray-600 text-white font-bold py-3 px-6 rounded-xl uppercase tracking-widest text-xs transition-colors">Cancel</button>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {pages.map(p => {
          const hasPin = p.lat != null && p.lng != null && !Number.isNaN(parseFloat(p.lat)) && !Number.isNaN(parseFloat(p.lng))
          return (
            <div key={p.id} className="bg-gray-900 border border-gray-800 p-4 rounded-xl flex justify-between items-center hover:border-gray-600 transition-colors gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img src={p.profile_pic || `https://api.dicebear.com/7.x/shapes/svg?seed=${p.name}`} className="w-10 h-10 rounded-full border border-gray-700 object-cover bg-black flex-shrink-0" alt="" referrerPolicy="no-referrer" onError={(e) => { e.target.onerror = null; e.target.src = `https://api.dicebear.com/7.x/shapes/svg?seed=${p.name}` }} />
                <div className="min-w-0">
                  <h4 className="font-bold text-white text-lg leading-tight truncate">{p.name}</h4>
                  <div className="flex flex-wrap gap-2 mt-1">
                      <span className={`text-[9px] px-2 py-0.5 rounded uppercase tracking-widest font-bold ${p.page_type === 'Venue' ? 'text-blue-400 border border-blue-500/30 bg-blue-900/20' : 'text-purple-400 border border-purple-500/30 bg-purple-900/20'}`}>
                      {p.page_type}
                      </span>
                      {p.page_type === 'Venue' && (
                          <span className={`text-[9px] px-2 py-0.5 rounded uppercase tracking-widest font-bold ${
                              hasPin
                                  ? 'text-emerald-300 border border-emerald-500/30 bg-emerald-950/30'
                                  : 'text-amber-300 border border-amber-500/30 bg-amber-950/30'
                          }`}>
                              {hasPin ? `📍 ${parseFloat(p.lat).toFixed(4)}, ${parseFloat(p.lng).toFixed(4)}` : '⚠️ No GPS Pin'}
                          </span>
                      )}
                      {p.owner_id && (
                          <span className="text-[9px] px-2 py-0.5 rounded uppercase tracking-widest font-bold text-cyan-400 border border-cyan-500/30 bg-cyan-900/20">
                              Linked
                          </span>
                      )}
                  </div>
                </div>
              </div>
              <div className="flex gap-2 flex-shrink-0">
                  <button type="button" onClick={() => editPage(p)} className="text-gray-400 hover:text-white border border-gray-700 hover:border-blue-500 px-3 py-2 rounded-lg text-xs font-bold transition-all">✏️</button>
                  <button type="button" onClick={() => deletePage(p.id)} className="bg-red-900/20 text-red-500 border border-red-900/50 px-3 py-2 rounded-lg text-xs font-bold hover:bg-red-500 hover:text-white transition-all">✕</button>
              </div>
            </div>
          )
        })}
      </div>

      {batchModalNode && (typeof document !== 'undefined' ? createPortal(batchModalNode, document.body) : batchModalNode)}
    </div>
  )
}
