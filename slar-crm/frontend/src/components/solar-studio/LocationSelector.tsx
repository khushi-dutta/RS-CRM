// =============================================================================
// Location Selector — satellite map for Solar Studio
// =============================================================================

import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Search, MapPin } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DELHI = { lat: 28.6139, lng: 77.209 };
const NOMINATIM = 'https://nominatim.openstreetmap.org';

interface LocationSelectorProps {
  onClose: () => void;
  onLocationSelect: (data: { address: string; lat: number; lng: number; elevation: number; imageUrl: string }) => void;
  /** Where the map starts: the site chosen before, or the lead's address. */
  initial?: { lat?: number | null; lng?: number | null; address?: string | null };
}

const coordinates = (lat: number, lng: number) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

export default function LocationSelector({ onClose, onLocationSelect, initial }: LocationSelectorProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const latestPick = useRef(0);

  const [searchText, setSearchText] = useState(initial?.address ?? '');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<{ lat: number; lng: number; address: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  /** Marks a place. Without an address, the nearest one is looked up. */
  const selectPlace = useCallback(async (latitude: number, longitude: number, address?: string) => {
    const pick = ++latestPick.current;
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = L.circleMarker([latitude, longitude], {
      radius: 10, color: '#ffffff', weight: 2, fillColor: '#f59e0b', fillOpacity: 1,
    }).addTo(map);
    map.setView([latitude, longitude], Math.max(map.getZoom(), 19));
    setError('');
    setLat(latitude.toFixed(6));
    setLng(longitude.toFixed(6));
    setSelectedLocation({ lat: latitude, lng: longitude, address: address || coordinates(latitude, longitude) });
    if (address) {
      setSearchText(address);
      return;
    }
    try {
      const res = await fetch(`${NOMINATIM}/reverse?lat=${latitude}&lon=${longitude}&format=json`);
      const found = (await res.json()).display_name;
      if (found && pick === latestPick.current) {
        setSearchText(found);
        setSelectedLocation({ lat: latitude, lng: longitude, address: found });
      }
    } catch {
      // The place works without its address; the coordinates are shown instead
    }
  }, []);

  useEffect(() => {
    if (!mapContainer.current) return;
    const map = L.map(mapContainer.current).setView([DELHI.lat, DELHI.lng], 18);
    L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'], attribution: 'Google Maps', maxZoom: 21,
    }).addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => { void selectPlace(e.latlng.lat, e.latlng.lng); });
    mapRef.current = map;
    if (initial?.lat && initial?.lng) void selectPlace(initial.lat, initial.lng, initial.address || undefined);
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map is made once; `initial` only says where it starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectPlace]);

  const handleAddressSearch = async () => {
    const query = searchText.trim();
    if (!query) return;
    setSearching(true);
    setError('');
    try {
      const res = await fetch(`${NOMINATIM}/search?q=${encodeURIComponent(query)}&format=json&limit=1`);
      const [place] = await res.json();
      if (place) await selectPlace(parseFloat(place.lat), parseFloat(place.lon), place.display_name);
      else setError('Address not found. Try a shorter one, or click the roof on the map.');
    } catch {
      setError('The address search did not answer. Click the roof on the map instead.');
    } finally {
      setSearching(false);
    }
  };

  const handleCoordSearch = () => {
    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    if (!(Math.abs(latitude) <= 85) || !(Math.abs(longitude) <= 180)) {
      setError('Enter a valid latitude and longitude');
      return;
    }
    void selectPlace(latitude, longitude);
  };

  const handleConfirm = () => {
    if (selectedLocation) onLocationSelect({ ...selectedLocation, elevation: 0, imageUrl: '' });
  };

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: '#0f1419',
      zIndex: 2000,
      display: 'flex',
      flexDirection: 'column',
    }}>
      {/* ── Header ── */}
      <div style={{
        background: '#1a1d27',
        borderBottom: '1px solid #2a2d3a',
        padding: '14px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <MapPin size={18} color="#f59e0b" />
          <div>
            <div style={{ color: '#f1f5f9', fontSize: 16, fontWeight: 600 }}>Select Location</div>
            <div style={{ color: '#64748b', fontSize: 12 }}>Search, enter coordinates, or click the map</div>
          </div>
        </div>
        <button onClick={onClose} style={{
          background: 'transparent', border: 'none', color: '#64748b',
          cursor: 'pointer', padding: 6, borderRadius: 6, display: 'flex',
        }}
          onMouseEnter={e => (e.currentTarget.style.color = '#f1f5f9')}
          onMouseLeave={e => (e.currentTarget.style.color = '#64748b')}
        >
          <X size={20} />
        </button>
      </div>

      {/* ── Search Bar ── */}
      <div style={{
        background: '#1a1d27',
        borderBottom: '1px solid #2a2d3a',
        padding: '12px 20px',
        display: 'flex',
        gap: 10,
        alignItems: 'flex-end',
        flexShrink: 0,
        flexWrap: 'wrap',
      }}>
        {/* Address search */}
        <div style={{ flex: 1, minWidth: 200 }}>
          <label style={{ display: 'block', color: '#64748b', fontSize: 11, marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Search Address
          </label>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748b', pointerEvents: 'none' }} />
            <input
              type="text"
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddressSearch()}
              placeholder="e.g. Connaught Place, New Delhi"
              style={{
                width: '100%', boxSizing: 'border-box',
                background: '#0f1419', border: '1px solid #2a2d3a',
                borderRadius: 6, padding: '8px 12px 8px 32px',
                color: '#f1f5f9', fontSize: 13, outline: 'none',
              }}
            />
          </div>
        </div>

        <button
          onClick={handleAddressSearch}
          disabled={searching}
          style={{
            background: '#2563eb', border: 'none', borderRadius: 6, padding: '8px 18px', color: 'white',
            fontSize: 13, fontWeight: 500, cursor: 'pointer', flexShrink: 0,
          }}
        >
          {searching ? 'Searching...' : 'Search'}
        </button>

        {/* Divider */}
        <div style={{ color: '#2a2d3a', fontSize: 20, paddingBottom: 4 }}>|</div>

        {/* Lat */}
        <div style={{ width: 140 }}>
          <label style={{ display: 'block', color: '#64748b', fontSize: 11, marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Latitude
          </label>
          <input
            type="text"
            value={lat}
            onChange={e => setLat(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCoordSearch()}
            placeholder="28.6139"
            style={{
              width: '100%', boxSizing: 'border-box',
              background: '#0f1419', border: '1px solid #2a2d3a',
              borderRadius: 6, padding: '8px 12px',
              color: '#f1f5f9', fontSize: 13, outline: 'none',
            }}
          />
        </div>

        {/* Lng */}
        <div style={{ width: 140 }}>
          <label style={{ display: 'block', color: '#64748b', fontSize: 11, marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Longitude
          </label>
          <input
            type="text"
            value={lng}
            onChange={e => setLng(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCoordSearch()}
            placeholder="77.2090"
            style={{
              width: '100%', boxSizing: 'border-box',
              background: '#0f1419', border: '1px solid #2a2d3a',
              borderRadius: 6, padding: '8px 12px',
              color: '#f1f5f9', fontSize: 13, outline: 'none',
            }}
          />
        </div>

        <button
          onClick={handleCoordSearch}
          style={{
            background: '#171717', border: 'none', borderRadius: 6,
            padding: '8px 18px', color: 'white', fontSize: 13,
            fontWeight: 500, cursor: 'pointer', flexShrink: 0,
          }}
          onMouseEnter={e => (e.currentTarget.style.background = '#2563eb')}
          onMouseLeave={e => (e.currentTarget.style.background = '#171717')}
        >
          Go
        </button>
      </div>

      {/* ── Map ── */}
      <div style={{ flex: 1, position: 'relative', minHeight: 0 }}>
        <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />

        {/* Crosshair hint */}
        {(error || !selectedLocation) && (
          <div style={{
            position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)',
            background: '#1a1d27cc', border: '1px solid #2a2d3a',
            borderRadius: 8, padding: '8px 16px',
            color: error ? '#f87171' : '#94a3b8', fontSize: 12, pointerEvents: 'none', zIndex: 1000,
          }}>
            {error || 'Click anywhere on the map to select a location'}
          </div>
        )}
      </div>

      {/* ── Footer ── */}
      <div style={{
        background: '#1a1d27',
        borderTop: '1px solid #2a2d3a',
        padding: '12px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
      }}>
        <div style={{ color: '#94a3b8', fontSize: 13, flex: 1, marginRight: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selectedLocation ? (
            <><span style={{ color: '#f59e0b', fontWeight: 600 }}>📍 </span>{selectedLocation.address}</>
          ) : (
            <span style={{ color: '#94a3b8' }}>No location selected yet</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
          <button
            onClick={onClose}
            style={{
              background: 'transparent', border: '1px solid #2a2d3a',
              borderRadius: 6, padding: '8px 18px',
              color: '#94a3b8', fontSize: 13, cursor: 'pointer',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = '#2a2d3a'; e.currentTarget.style.color = '#f1f5f9'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#94a3b8'; }}
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={!selectedLocation}
            style={{
              background: selectedLocation ? '#f59e0b' : '#1e2030',
              border: 'none', borderRadius: 6,
              padding: '8px 22px', color: selectedLocation ? '#000' : '#94a3b8',
              fontSize: 13, fontWeight: 600,
              cursor: selectedLocation ? 'pointer' : 'not-allowed',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => { if (selectedLocation) e.currentTarget.style.background = '#d97706'; }}
            onMouseLeave={e => { if (selectedLocation) e.currentTarget.style.background = '#f59e0b'; }}
          >
            Use This Location
          </button>
        </div>
      </div>
    </div>
  );
}
