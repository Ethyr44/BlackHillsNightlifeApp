// Shared Google Maps JS API loader used by Map.jsx, AdminPages.jsx, and AdminDebug.jsx
// Prevents #google-maps-script callback deadlocks and guarantees marker/places/geocoding libraries are ready.

let googleMapsLoaderPromise = null
let cachedAdvancedMarker = null

export function ensureGoogleMapsLoaded() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'))
  }

  const loadLibraries = async () => {
    if (window.google?.maps?.importLibrary) {
      const [mapsLib, , , markerLib] = await Promise.all([
        window.google.maps.importLibrary('maps'),
        window.google.maps.importLibrary('places').catch(() => null),
        window.google.maps.importLibrary('geocoding').catch(() => null),
        window.google.maps.importLibrary('marker').catch(() => null),
      ])
      if (mapsLib?.Map && !window.google.maps.Map) {
        window.google.maps.Map = mapsLib.Map
      }
      if (mapsLib?.ColorScheme && !window.google.maps.ColorScheme) {
        window.google.maps.ColorScheme = mapsLib.ColorScheme
      }
      if (markerLib?.AdvancedMarkerElement) {
        cachedAdvancedMarker = markerLib.AdvancedMarkerElement
        if (!window.google.maps.marker) {
          window.google.maps.marker = markerLib
        }
      }
    }
    if (!window.google?.maps?.Map) {
      throw new Error('Google Maps API failed to initialize.')
    }
    return window.google.maps
  }

  if (window.google?.maps?.Map && (cachedAdvancedMarker || window.google?.maps?.marker?.AdvancedMarkerElement)) {
    return loadLibraries()
  }

  if (googleMapsLoaderPromise) return googleMapsLoaderPromise

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      googleMapsLoaderPromise = null
      return reject(new Error('Missing VITE_GOOGLE_MAPS_API_KEY in environment.'))
    }

    const existing = document.getElementById('google-maps-script')
    if (!existing) {
      const script = document.createElement('script')
      script.id = 'google-maps-script'
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,marker&map_ids=e48372c619f58e7f83289663&v=weekly&loading=async`
      script.async = true
      script.defer = true
      script.onerror = () => {
        script.remove()
        googleMapsLoaderPromise = null
        reject(new Error('Could not load Google Maps JS API script.'))
      }
      document.head.appendChild(script)
    }

    const startedAt = Date.now()
    const timer = setInterval(() => {
      if (window.google?.maps?.Map || window.google?.maps?.importLibrary) {
        clearInterval(timer)
        loadLibraries()
          .then(resolve)
          .catch((err) => {
            googleMapsLoaderPromise = null
            reject(err)
          })
      } else if (Date.now() - startedAt > 12000) {
        clearInterval(timer)
        googleMapsLoaderPromise = null
        reject(new Error('Timed out waiting for Google Maps JS API.'))
      }
    }, 100)
  })

  return googleMapsLoaderPromise
}

export function getAdvancedMarkerCtor() {
  return cachedAdvancedMarker || window.google?.maps?.marker?.AdvancedMarkerElement || null
}
