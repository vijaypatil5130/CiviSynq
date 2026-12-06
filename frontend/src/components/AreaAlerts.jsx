import { useEffect, useState } from 'react';
import { API_URL } from '../config/api';

function AreaAlerts() {
  const [alerts, setAlerts] = useState([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch(`${API_URL}/intelligence/citizen/area-alerts`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Nearby alerts unavailable.');
        setAlerts(data.alerts || []);
        setNote(data.note || '');
      } catch (err) {
        setError(err.message);
      }
    };
    load();
  }, []);

  return (
    <section style={{ background: '#fff', border: '1px solid #dbe3ee', borderRadius: 14, padding: 18, margin: '18px 0' }}>
      <p style={{ color: '#0f766e', fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>AREA-BASED CIVIC ALERTS</p>
      <h2 style={{ margin: '4px 0 8px' }}>Unresolved issues near your reported area</h2>
      <p style={{ fontSize: 13, color: '#64748b' }}>Nearby issue feed based on the map location of your latest report.</p>
      {error && <p role="alert">{error}</p>}
      {!error && !alerts.length && <p style={{ fontSize: 13 }}>{note || 'No nearby unresolved issues found.'}</p>}
      {alerts.map(item => (
        <div key={item._id} style={{ borderTop: '1px solid #e2e8f0', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <strong>{item.title}</strong>
            <p style={{ margin: '3px 0', fontSize: 13 }}>{item.category} · {item.location}</p>
            <small>{item.status}</small>
          </div>
          <strong style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{item.distanceMetres} m</strong>
        </div>
      ))}
    </section>
  );
}

export default AreaAlerts;
