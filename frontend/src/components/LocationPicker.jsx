import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  useMap,
  useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import { API_URL } from '../config/api';
import 'leaflet/dist/leaflet.css';

const markerIcon = new L.Icon({
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41]
});

function MapCamera({ position }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.flyTo([position.lat, position.lng], Math.max(map.getZoom(), 16), { duration: 0.7 });
  }, [position, map]);
  return null;
}

function MapClickHandler({ onMapClick }) {
  useMapEvents({
    click(event) {
      onMapClick({ lat: event.latlng.lat, lng: event.latlng.lng });
    }
  });
  return null;
}

function LocationPicker({ value = '', onAddressChange, onLocationSelect }) {
  const [position, setPosition] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState('');
  const skipNextSearch = useRef(false);

  const initialCenter = useMemo(() => [15.3647, 75.1240], []);

  useEffect(() => {
    const query = String(value || '').trim();
    if (skipNextSearch.current) {
      skipNextSearch.current = false;
      return undefined;
    }
    if (query.length < 3) {
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`${API_URL}/intelligence/geocode/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Location search failed.');
        const results = data.results || [];
        setSuggestions(results);

        // Automatically center the map and place a marker at the best match.
        if (results.length) {
          const first = results[0];
          const coords = { lat: Number(first.lat), lng: Number(first.lng), address: first.label };
          setPosition(coords);
          if (first.label && first.label !== query) skipNextSearch.current = true;
          onLocationSelect?.(coords);
        } else {
          setMessage('No matching location found. Try adding a nearby landmark or area.');
        }
      } catch (error) {
        if (error.name !== 'AbortError') setMessage(error.message || 'Location search is unavailable.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 550);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, onLocationSelect]);

  const chooseSuggestion = (item) => {
    const coords = { lat: Number(item.lat), lng: Number(item.lng), address: item.label };
    skipNextSearch.current = true;
    setPosition(coords);
    setSuggestions([]);
    setMessage('');
    onAddressChange?.(item.label);
    onLocationSelect?.(coords);
  };

  const handleMapClick = async (coords) => {
    setPosition(coords);
    setSuggestions([]);
    setMessage('Finding the address for the selected map point...');
    onAddressChange?.('');
    onLocationSelect?.(coords);
    try {
      const response = await fetch(`${API_URL}/intelligence/geocode/reverse?lat=${coords.lat}&lng=${coords.lng}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Reverse location lookup failed.');
      skipNextSearch.current = true;
      onAddressChange?.(data.location);
      onLocationSelect?.({ ...coords, address: data.location });
      setMessage('Map point and address are synchronized.');
    } catch {
      setMessage('Coordinates selected. Address lookup was unavailable; you can type the landmark.');
    }
  };

  const detectCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMessage('This browser does not support location detection.');
      return;
    }
    setMessage('Detecting your current location...');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => handleMapClick({ lat: coords.latitude, lng: coords.longitude }),
      () => setMessage('Location permission was not granted. You can search or select on the map.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="civisynq-location-picker">
      <label htmlFor="issue-location-search">Search issue location</label>
      <input
        id="issue-location-search"
        type="text"
        value={value}
        onChange={(event) => onAddressChange?.(event.target.value)}
        placeholder="Type street, area or landmark..."
        autoComplete="off"
        required
      />
      {searching && <small>Finding location on map...</small>}
      {String(value || '').trim().length >= 3 && suggestions.length > 0 && (
        <div className="location-suggestions" style={{ display: 'grid', gap: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', marginTop: 6, maxHeight: 190, overflowY: 'auto' }}>
          {suggestions.map((item, index) => (
            <button type="button" key={`${item.lat}-${item.lng}-${index}`} onClick={() => chooseSuggestion(item)} style={{ textAlign: 'left', padding: 9, border: 0, background: '#f8fafc', borderRadius: 6, cursor: 'pointer' }}>
              <span>📍</span> {item.label}
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={detectCurrentLocation} style={{ margin: '10px 0', padding: '9px 12px' }}>
        Use my current location
      </button>
      <MapContainer
        center={initialCenter}
        zoom={13}
        style={{ height: '350px', width: '100%', borderRadius: '12px', zIndex: 1 }}
      >
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapCamera position={position} />
        <MapClickHandler onMapClick={handleMapClick} />
        {position && <Marker position={[position.lat, position.lng]} icon={markerIcon} />}
      </MapContainer>
      {position && (
        <p style={{ fontSize: 13, marginTop: 8 }}>
          <strong>Selected coordinates:</strong> {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
        </p>
      )}
      {message && <p role="status" style={{ fontSize: 13, color: '#475569' }}>{message}</p>}
      <small>Choose a search suggestion or click the map. The address and marker update together.</small>
    </div>
  );
}

export default LocationPicker;
