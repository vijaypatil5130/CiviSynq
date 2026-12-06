import { useState } from 'react';
import { API_URL } from '../config/api';

function CitizenVerificationActions({ complaint, canVerify, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!complaint.afterImage) return null;

  const submit = async decision => {
    const note = decision === 'still_exists'
      ? (window.prompt('Tell the admin what is still wrong (optional):') || '')
      : '';
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/intelligence/citizen/${complaint._id}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ decision, note })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Verification failed.');
      setMessage(data.message);
      onUpdated?.(data.complaint);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ border: '1px solid #99f6e4', background: '#f0fdfa', borderRadius: 10, padding: 12, margin: '12px 0' }}>
      <strong>Repair evidence · {complaint.verificationStatus || 'Awaiting Verification'}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 8, marginTop: 8 }}>
        {(complaint.beforeImage || complaint.image) && (
          <div>
            <small>Before</small>
            <img src={complaint.beforeImage || complaint.image} alt="Before repair evidence" style={{ width: '100%', height: 130, objectFit: 'cover', borderRadius: 8 }} />
          </div>
        )}
        <div>
          <small>After</small>
          <img src={complaint.afterImage} alt="After repair evidence" style={{ width: '100%', height: 130, objectFit: 'cover', borderRadius: 8 }} />
        </div>
      </div>
      {complaint.afterImageUploadedAt && <small>Uploaded {new Date(complaint.afterImageUploadedAt).toLocaleString()}</small>}
      {canVerify && complaint.verificationStatus !== 'Verified' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          <button type="button" disabled={busy} onClick={() => submit('resolved')}>Yes, resolved</button>
          <button type="button" disabled={busy} onClick={() => submit('still_exists')}>Still exists</button>
        </div>
      )}
      {!canVerify && <small>Only the reporter or a citizen who supported this issue can verify it.</small>}
      {message && <p role="status" style={{ fontSize: 13 }}>{message}</p>}
    </section>
  );
}

export default CitizenVerificationActions;
