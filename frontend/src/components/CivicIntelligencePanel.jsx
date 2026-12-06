import { useEffect, useState } from 'react';
import { API_URL } from '../config/api';
import { MapContainer, TileLayer, Circle, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const rippleIcon = new L.Icon({
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41]
});

function CivicIntelligencePanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`${API_URL}/intelligence/admin/overview`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
          signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Unable to load civic intelligence.');
        setData(result);
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, []);

  const panel = { background: '#fff', border: '1px solid #dbe3ee', borderRadius: 14, padding: 16 };
  if (loading) return <section style={panel}><h2>CiviSynq Intelligence</h2><p>Calculating impact, ripple clusters and ward performance...</p></section>;
  if (error) return <section style={panel}><h2>CiviSynq Intelligence</h2><p role="alert">{error}</p></section>;
  if (!data) return null;

  return (
    <section style={{ display: 'grid', gap: 16, margin: '22px 0' }}>
      <div style={panel}>
        <p style={{ color: '#0f766e', fontWeight: 800, fontSize: 12, letterSpacing: 1 }}>CIVIC INTELLIGENCE ENGINE</p>
        <h2 style={{ margin: '4px 0 12px' }}>From complaints to civic action</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>
          {[
            ['High-impact issues', data.summary.highImpact],
            ['Ripple clusters', data.summary.rippleClusters],
            ['Wards tracked', data.summary.wardsTracked],
            ['Overdue issues', data.summary.overdue]
          ].map(([label, value]) => (
            <div key={label} style={{ background: '#f1f5f9', borderRadius: 10, padding: 12 }}>
              <strong style={{ display: 'block', fontSize: 25 }}>{value}</strong>
              <span style={{ fontSize: 12, color: '#475569' }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...panel, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 18 }}>
        <div>
          <h3>Highest Civic Impact</h3>
          {data.rankedComplaints.length === 0 && <p>No complaints available yet.</p>}
          {data.rankedComplaints.slice(0, 8).map(item => (
            <div key={item._id} style={{ borderTop: '1px solid #e2e8f0', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong>{item.title}</strong><strong>{item.impactScore}/100</strong>
              </div>
              <small>{item.category} · {item.location}</small>
              <div style={{ height: 6, background: '#e2e8f0', borderRadius: 8, marginTop: 7 }}>
                <div style={{ width: `${item.impactScore}%`, height: '100%', background: '#0f766e', borderRadius: 8 }} />
              </div>
            </div>
          ))}
          {data.rankedComplaints.slice(0, 8).map(item => (
            <small key={`factors-${item._id}`} style={{ display: 'block', marginTop: 4, color: '#64748b' }}>
              {item.title}: severity {item.impactFactors?.severity ?? 0}, affected people {item.impactFactors?.affectedPeople ?? 0}, recurrence {item.impactFactors?.recurrence ?? 0}, age {item.impactFactors?.age ?? 0}, support {item.impactFactors?.support ?? 0}
            </small>
          ))}
          <small>Scores use citizen-estimated severity and affected population plus recurrence, age and community support. They are prioritization estimates, not official emergency classifications.</small>
        </div>
        <div>
          <h3>Civic Ripple Clusters</h3>
          {data.rippleClusters.length === 0 && <p>No nearby same-category clusters detected yet.</p>}
          {data.rippleClusters.map((cluster, index) => (
            <div key={`${cluster.category}-${index}`} style={{ borderTop: '1px solid #e2e8f0', padding: '10px 0' }}>
              <strong>{cluster.category} · {cluster.reportCount} nearby reports</strong>
              <p style={{ fontSize: 13, margin: '4px 0' }}>{cluster.locations.map(item => item.location).join(' • ')}</p>
              <small>Reports within a 500 m connected cluster. This indicates a possible shared problem, not proof of a common cause.</small>
            </div>
          ))}
        </div>
        {data.rippleClusters.length > 0 && (
          <div style={{ gridColumn: '1 / -1' }}>
            <h3>Civic Ripple Map</h3>
            <MapContainer center={[15.3647, 75.1240]} zoom={12} style={{ height: 340, width: '100%', borderRadius: 10, zIndex: 1 }}>
              <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              {data.rippleClusters.map((cluster, index) => (
                <Circle key={`ripple-circle-${index}`} center={[cluster.center.latitude, cluster.center.longitude]} radius={500} pathOptions={{ color: '#0f766e', fillColor: '#14b8a6', fillOpacity: 0.12 }} />
              ))}
              {data.rippleClusters.flatMap(cluster => cluster.locations.map(item => (
                <Marker key={item.id} position={[item.latitude, item.longitude]} icon={rippleIcon}>
                  <Popup><strong>{item.title}</strong><br />{cluster.category}<br />{item.location}<br />{item.status}</Popup>
                </Marker>
              )))}
            </MapContainer>
            <small>Circles indicate nearby same-category complaint clusters within an estimated 500 m radius. They suggest a possible shared issue, not a confirmed common cause.</small>
          </div>
        )}
      </div>

      <div style={panel}>
        <h3>Ward-wise Civic Performance</h3>
        {data.wardPerformance.length === 0 ? <p>No ward records available.</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr>{['Ward', 'Reports', 'Resolved', 'Pending', 'In Progress', 'Resolution rate', 'Avg. hours'].map(item => <th key={item} style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #cbd5e1' }}>{item}</th>)}</tr></thead>
              <tbody>{data.wardPerformance.map(row => (
                <tr key={row.ward}>
                  <td style={{ padding: 8, borderBottom: '1px solid #e2e8f0' }}>{row.ward}</td>
                  <td style={{ padding: 8 }}>{row.total}</td>
                  <td style={{ padding: 8 }}>{row.resolved}</td>
                  <td style={{ padding: 8 }}>{row.pending}</td>
                  <td style={{ padding: 8 }}>{row.inProgress}</td>
                  <td style={{ padding: 8 }}>{row.resolutionRate}%</td>
                  <td style={{ padding: 8 }}>{row.averageResolutionHours ?? '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <small>Ward comparisons become meaningful as admins assign ward details to complaints.</small>
      </div>

      <div style={panel}>
        <h3>SLA Escalations</h3>
        {data.overdueComplaints.length === 0 ? <p>No overdue complaints at this time.</p> : data.overdueComplaints.map(item => (
          <div key={item._id} style={{ borderTop: '1px solid #e2e8f0', padding: '9px 0' }}>
            <strong>{item.title}</strong>
            <p style={{ margin: '3px 0', fontSize: 13 }}>{item.category} · {item.location} · {item.department || 'Department not assigned'}</p>
            <small>Target deadline: {new Date(item.slaDueAt).toLocaleString()} · Escalation level {item.escalationLevel || 0}</small>
          </div>
        ))}
        <small>SLA targets are default category-based response targets and can be refined to match municipal service rules.</small>
      </div>
    </section>
  );
}

export default CivicIntelligencePanel;
