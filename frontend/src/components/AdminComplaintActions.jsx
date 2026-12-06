import { useState } from 'react';
import { API_URL } from '../config/api';

function AdminComplaintActions({ complaint, onUpdated }) {
  const [department, setDepartment] = useState(complaint.department || '');
  const [assignedStaff, setAssignedStaff] = useState(complaint.assignedStaff || '');
  const [ward, setWard] = useState(complaint.ward || '');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const token = localStorage.getItem('token');

  const saveAssignment = async () => {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/intelligence/admin/${complaint._id}/assignment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ department, assignedStaff, ward })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save assignment.');
      setMessage('Assignment saved.');
      onUpdated?.(data.complaint);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadAfterPhoto = async () => {
    if (!photo) {
      setMessage('Choose an after-repair photo first.');
      return;
    }
    const body = new FormData();
    body.append('afterImage', photo);
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/intelligence/admin/${complaint._id}/after-photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'After-photo upload failed.');
      setMessage('After photo uploaded. Waiting for citizen verification.');
      setPhoto(null);
      onUpdated?.(data.complaint);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ borderTop: '1px solid #e2e8f0', marginTop: 14, paddingTop: 14, display: 'grid', gap: 10 }}>
      <strong>Department & Ward Assignment</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
        <select value={department} onChange={e => setDepartment(e.target.value)} aria-label="Responsible department">
          <option value="">Select department</option>
          {['Road Maintenance', 'Water Supply', 'Electricity', 'Sanitation', 'Drainage', 'General Civic Services'].map(item => <option key={item}>{item}</option>)}
        </select>
        <input value={assignedStaff} onChange={e => setAssignedStaff(e.target.value)} placeholder="Assigned staff / officer" aria-label="Assigned staff" />
        <input value={ward} onChange={e => setWard(e.target.value)} placeholder="Ward name / number" aria-label="Ward" />
      </div>
      <button type="button" onClick={saveAssignment} disabled={busy || !department}>Save assignment</button>

      <strong>Before-and-After Repair Evidence</strong>
      {complaint.afterImage && (
        <p style={{ color: '#166534', fontSize: 13, margin: 0 }}>
          After photo uploaded · {complaint.verificationStatus || 'Awaiting Verification'}
        </p>
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setPhoto(e.target.files?.[0] || null)} />
      <button type="button" onClick={uploadAfterPhoto} disabled={busy || !photo}>
        {busy ? 'Saving...' : 'Upload After-Repair Photo & Request Verification'}
      </button>
      {message && <small role="status">{message}</small>}
    </div>
  );
}

export default AdminComplaintActions;
